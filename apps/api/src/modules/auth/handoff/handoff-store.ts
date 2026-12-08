import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';

// The hand-off store of a system-browser Google sign-in (ADR-005 decision 4 and its Amendment of
// 08/Dec/2026 · P1.AUTH.03 / 04 / 06 · add-android-shell design D6): in process, keyed by the challenge,
// one API instance (ADR-008 names the revisit trigger). An entry is `pending` from the start and `parked`
// once the callback made the session; it is gone when collected or 5 minutes after the start (no step
// extends it). An API restart loses every entry; the person taps *Continue with Google* again (R5).

export const HANDOFF_TTL_MS = 5 * 60 * 1000;
const SWEEP_EVERY_MS = 60_000;

const sha256 = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest();
const newSecret = (): string => randomBytes(32).toString('base64url');
const sameSecret = (sent: string, expected: Buffer): boolean =>
  timingSafeEqual(sha256(sent), expected);

/** The session of a finished sign-in: the plain token exists only here, never in the database. */
export interface ParkedSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly token: string;
  readonly deviceLabel: string | null;
}

export type Collected =
  | { readonly kind: 'pending' }
  | { readonly kind: 'parked'; readonly session: ParkedSession }
  | { readonly kind: 'wrong_code' }
  | { readonly kind: 'invalid' };

type Entry =
  | { readonly state: 'pending'; readonly expiresAt: number }
  | {
      readonly state: 'parked';
      readonly expiresAt: number;
      readonly session: ParkedSession;
      /** `sha256` of the one-time code the shell's deep link carries; the poll needs it with the verifier. */
      readonly code: Buffer;
    };

@Injectable()
export class HandoffStore {
  private readonly entries = new Map<string, Entry>();
  private lastSweep: number | undefined;

  constructor(private readonly clock: Clock) {}

  /** The number of entries held — for tests. */
  get size(): number {
    return this.entries.size;
  }

  /** Registers `challenge` as pending for 5 minutes. A live parked entry is left as it is. */
  begin(challenge: string): void {
    const now = this.now();
    if (this.live(challenge, now)?.state === 'parked') return;
    this.entries.set(challenge, { state: 'pending', expiresAt: now + HANDOFF_TTL_MS });
  }

  /** Whether `challenge` still waits for Google's answer. */
  isPending(challenge: string): boolean {
    return this.live(challenge, this.now())?.state === 'pending';
  }

  /**
   * Parks the session under a pending challenge and returns the one-time code the app must send with
   * its verifier — only its hash is kept; undefined when the challenge is unknown, expired or parked.
   */
  park(challenge: string, session: ParkedSession): string | undefined {
    const entry = this.live(challenge, this.now());
    if (entry?.state !== 'pending') return undefined;
    const code = newSecret();
    this.entries.set(challenge, {
      state: 'parked',
      expiresAt: entry.expiresAt,
      session,
      code: sha256(code),
    });
    return code;
  }

  /**
   * The app's poll. Pending → `pending`. Parked → the session once, when the code matches; without a
   * code the answer is still `pending`, so the holder of a verifier alone learns nothing; a wrong code
   * → `wrong_code`, the entry stays.
   */
  collect(challenge: string, code: string | undefined): Collected {
    const entry = this.live(challenge, this.now());
    if (entry === undefined) return { kind: 'invalid' };
    if (entry.state === 'pending' || code === undefined) return { kind: 'pending' };
    if (!sameSecret(code, entry.code)) return { kind: 'wrong_code' };
    this.entries.delete(challenge);
    return { kind: 'parked', session: entry.session };
  }

  private now(): number {
    const now = this.clock.now().getTime();
    this.sweep(now);
    return now;
  }

  /** The entry when it has not expired; an expired one is dropped on the way out. */
  private live(challenge: string, now: number): Entry | undefined {
    const entry = this.entries.get(challenge);
    if (entry === undefined) return undefined;
    if (now >= entry.expiresAt) {
      this.entries.delete(challenge);
      return undefined;
    }
    return entry;
  }

  /** Once a minute: drops every expired entry, so the map does not keep abandoned sign-ins. */
  private sweep(now: number): void {
    if (this.lastSweep !== undefined && now - this.lastSweep < SWEEP_EVERY_MS) return;
    this.lastSweep = now;
    for (const [challenge, entry] of this.entries) {
      if (now >= entry.expiresAt) this.entries.delete(challenge);
    }
  }
}
