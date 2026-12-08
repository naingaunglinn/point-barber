import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';

// The hand-off store of a system-browser Google sign-in (ADR-005 decision 4 · P1.AUTH.03 / 04 / 06 ·
// add-android-shell design D6): in process, keyed by the challenge, one API instance (ADR-008 names the
// revisit trigger). An entry is `pending` from the start, `parked` once the callback made the session,
// and gone when it is collected or when 5 minutes have passed since the start (the callback does not
// extend it). An API restart loses every entry; the person taps *Continue with Google* again (R5).

export const HANDOFF_TTL_MS = 5 * 60 * 1000;
const SWEEP_EVERY_MS = 60_000;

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
  | { readonly kind: 'invalid' };

type Entry =
  | { readonly state: 'pending'; readonly expiresAt: number }
  | { readonly state: 'parked'; readonly expiresAt: number; readonly session: ParkedSession };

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

  /** Whether `challenge` still waits for its callback. */
  isPending(challenge: string): boolean {
    return this.live(challenge, this.now())?.state === 'pending';
  }

  /** Parks the session under a still-pending challenge; false when it is unknown, expired or parked. */
  park(challenge: string, session: ParkedSession): boolean {
    const entry = this.live(challenge, this.now());
    if (entry?.state !== 'pending') return false;
    this.entries.set(challenge, { state: 'parked', expiresAt: entry.expiresAt, session });
    return true;
  }

  /** Pending → left in place; parked → removed and returned (single use); otherwise invalid. */
  collect(challenge: string): Collected {
    const entry = this.live(challenge, this.now());
    if (entry === undefined) return { kind: 'invalid' };
    if (entry.state === 'pending') return { kind: 'pending' };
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
