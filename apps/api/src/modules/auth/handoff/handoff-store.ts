import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';

// The hand-off store of a system-browser Google sign-in (ADR-005 decision 4 and its Amendment of
// 08/Dec/2026 · P1.AUTH.03 / 04 / 06 · add-android-shell design D6): in process, keyed by the challenge,
// one API instance (ADR-008 names the revisit trigger). An entry is `pending` from the start; for the
// installed iPhone app it becomes `confirming` when Google has answered and the browser must still confirm
// (no session exists yet); it is `parked` once the session exists; it is gone when collected, cancelled
// or 5 minutes after the start (no step extends it). An API restart loses every entry; the person taps
// *Continue with Google* again (R5).

export const HANDOFF_TTL_MS = 5 * 60 * 1000;
const SWEEP_EVERY_MS = 60_000;

const sha256 = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest();
const newSecret = (): string => randomBytes(32).toString('base64url');
const sameSecret = (sent: string, expected: Buffer): boolean =>
  timingSafeEqual(sha256(sent), expected);

/** Who finished Google, for the confirm step of the installed iPhone app (no session yet). */
export interface ConfirmIdentity {
  readonly userId: string;
  readonly email: string;
  /** Google's `sub` to store at the first Google sign-in of an unlinked user; null when already linked. */
  readonly linkSubject: string | null;
  readonly subject: string;
}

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

export interface Confirmation {
  readonly challenge: string;
  readonly identity: ConfirmIdentity;
}

type Entry =
  | { readonly state: 'pending'; readonly expiresAt: number }
  | {
      readonly state: 'confirming';
      readonly expiresAt: number;
      /** `sha256` of the confirm cookie's id; undefined once the confirm answer used it up. */
      readonly confirm: Buffer | undefined;
      readonly identity: ConfirmIdentity;
    }
  | {
      readonly state: 'parked';
      readonly expiresAt: number;
      readonly session: ParkedSession;
      /** The shell's one-time code (hash); null for the confirmed iPhone app, whose binding is the confirm step. */
      readonly code: Buffer | null;
    };

@Injectable()
export class HandoffStore {
  private readonly entries = new Map<string, Entry>();
  /** `sha256(confirm id)` as hex → challenge, for the confirming entries. */
  private readonly confirms = new Map<string, string>();
  private lastSweep: number | undefined;

  constructor(private readonly clock: Clock) {}

  /** The number of entries held — for tests. */
  get size(): number {
    return this.entries.size;
  }

  /** Registers `challenge` as pending for 5 minutes. A live entry past `pending` is left as it is. */
  begin(challenge: string): void {
    const now = this.now();
    const live = this.live(challenge, now);
    if (live !== undefined && live.state !== 'pending') return;
    this.entries.set(challenge, { state: 'pending', expiresAt: now + HANDOFF_TTL_MS });
  }

  /** Whether `challenge` still waits for Google's answer. */
  isPending(challenge: string): boolean {
    return this.live(challenge, this.now())?.state === 'pending';
  }

  /**
   * The installed iPhone app: Google answered, the browser must confirm. Returns the id of the confirm
   * cookie and the seconds the flow has left (the cookie's `Max-Age`); undefined when the challenge is
   * not pending any more.
   */
  awaitConfirmation(
    challenge: string,
    identity: ConfirmIdentity,
  ): { readonly id: string; readonly maxAge: number } | undefined {
    const now = this.now();
    const entry = this.live(challenge, now);
    if (entry?.state !== 'pending') return undefined;
    const id = newSecret();
    const hash = sha256(id);
    this.entries.set(challenge, {
      state: 'confirming',
      expiresAt: entry.expiresAt,
      confirm: hash,
      identity,
    });
    this.confirms.set(hash.toString('hex'), challenge);
    return { id, maxAge: Math.max(1, Math.ceil((entry.expiresAt - now) / 1000)) };
  }

  /** The confirm answer: the cookie's id is used up (single use) and its flow returned. */
  takeConfirmation(id: string): Confirmation | undefined {
    const now = this.now();
    const hash = sha256(id).toString('hex');
    const challenge = this.confirms.get(hash);
    if (challenge === undefined) return undefined;
    this.confirms.delete(hash);
    const entry = this.live(challenge, now);
    if (entry?.state !== 'confirming') return undefined;
    this.entries.set(challenge, { ...entry, confirm: undefined });
    return { challenge, identity: entry.identity };
  }

  /**
   * Parks the session under a challenge that waits for it. With `withCode` (the shell) it returns the
   * one-time code the app must send with its verifier — only its hash is kept; without (the confirmed
   * iPhone app) `null`; `undefined` when the challenge is unknown, expired or already parked.
   */
  park(challenge: string, session: ParkedSession, withCode: boolean): string | null | undefined {
    const entry = this.live(challenge, this.now());
    if (entry === undefined || entry.state === 'parked') return undefined;
    const code = withCode ? newSecret() : null;
    this.forgetConfirm(entry);
    this.entries.set(challenge, {
      state: 'parked',
      expiresAt: entry.expiresAt,
      session,
      code: code === null ? null : sha256(code),
    });
    return code;
  }

  /** Ends a flow without a session (the confirm step was cancelled or refused). */
  drop(challenge: string): void {
    const entry = this.entries.get(challenge);
    if (entry !== undefined) this.forgetConfirm(entry);
    this.entries.delete(challenge);
  }

  /**
   * The app's poll. Waiting (pending, confirming) → `pending`. Parked → the session once, when the
   * shell's code matches (or the entry needs none); without a code the answer is still `pending`, so
   * the holder of a verifier alone learns nothing; a wrong code → `wrong_code`, the entry stays.
   */
  collect(challenge: string, code: string | undefined): Collected {
    const entry = this.live(challenge, this.now());
    if (entry === undefined) return { kind: 'invalid' };
    if (entry.state !== 'parked') return { kind: 'pending' };
    if (entry.code !== null) {
      if (code === undefined) return { kind: 'pending' };
      if (!sameSecret(code, entry.code)) return { kind: 'wrong_code' };
    }
    this.entries.delete(challenge);
    return { kind: 'parked', session: entry.session };
  }

  private forgetConfirm(entry: Entry): void {
    if (entry.state === 'confirming' && entry.confirm !== undefined) {
      this.confirms.delete(entry.confirm.toString('hex'));
    }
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
      this.forgetConfirm(entry);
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
      if (now >= entry.expiresAt) {
        this.forgetConfirm(entry);
        this.entries.delete(challenge);
      }
    }
  }
}
