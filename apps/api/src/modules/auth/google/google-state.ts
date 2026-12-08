import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';

// The pending Google sign-ins (design D7): in process, keyed by `sha256(state)`, 10 minutes, single
// use — the single-instance trade-off ADR-005 makes for the hand-off store. An API restart loses the
// pending sign-ins; the person taps the button again.

export const STATE_TTL_MS = 10 * 60 * 1000;

export interface PendingSignIn {
  readonly codeVerifier: string;
  readonly nonce: string;
  readonly returnTo: string | undefined;
  /** `shell` / `pwa` with the challenge of the hand-off (P1.AUTH.03); `web` has none. */
  readonly handoff: { readonly client: 'shell' | 'pwa'; readonly challenge: string } | undefined;
  readonly createdAt: number;
}

const keyOf = (state: string): string => createHash('sha256').update(state, 'utf8').digest('hex');

@Injectable()
export class GoogleStateStore {
  private readonly pending = new Map<string, PendingSignIn>();

  constructor(private readonly clock: Clock) {}

  put(state: string, value: Omit<PendingSignIn, 'createdAt'>): void {
    this.sweep();
    this.pending.set(keyOf(state), { ...value, createdAt: this.clock.now().getTime() });
  }

  /** The pending sign-in of `state`, removed on the way out; undefined when unknown or expired. */
  take(state: string): PendingSignIn | undefined {
    const key = keyOf(state);
    const value = this.pending.get(key);
    this.pending.delete(key);
    if (value === undefined) return undefined;
    return this.clock.now().getTime() - value.createdAt < STATE_TTL_MS ? value : undefined;
  }

  private sweep(): void {
    const now = this.clock.now().getTime();
    for (const [key, value] of this.pending) {
      if (now - value.createdAt >= STATE_TTL_MS) this.pending.delete(key);
    }
  }
}

/** A longer return path is dropped: the pending store keeps it for 10 minutes (PR #21 review item 8). */
export const RETURN_TO_MAX = 2048;

/**
 * `return_to` of the staff host only (design D7 · OpenAPI `^/[^/].*$`): no backslash, no control
 * character, at most RETURN_TO_MAX characters, and resolved against the app origin it stays there.
 * Anything else is dropped.
 */
export function safeReturnTo(value: string | undefined, appOrigin: string): string | undefined {
  if (value === undefined || value.length > RETURN_TO_MAX) return undefined;
  if (!/^\/[^/].*$/.test(value) || value.includes('\\')) return undefined;
  if (/[\u0000-\u001f\u007f]/.test(value)) return undefined;
  if (!URL.canParse(value, appOrigin) || new URL(value, appOrigin).origin !== appOrigin) {
    return undefined;
  }
  return value;
}
