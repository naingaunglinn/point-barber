import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { Injectable } from '@nestjs/common';

import { Clock } from '../../../common/clock/clock.js';

// The hand-off store of a system-browser Google sign-in (ADR-005 decision 4 and its Amendment of
// 08/Dec/2026 · P1.AUTH.03 / 04 / 06 · add-android-shell design D6): in process, keyed by the challenge,
// one API instance (ADR-008 names the revisit trigger). An entry is `pending` from the start; for the
// installed iPhone app it becomes `awaiting` when Google has answered and the browser must still confirm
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
  readonly deviceLabel: string | null;
  readonly identity: ConfirmIdentity;
}

type Entry =
  | { readonly state: 'pending'; readonly expiresAt: number; readonly deviceLabel: string | null }
  | {
      readonly state: 'awaiting';
      readonly expiresAt: number;
      readonly deviceLabel: string | null;
      readonly ticket: Buffer | undefined;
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
  /** `sha256(ticket)` as hex → challenge, for the awaiting entries. */
  private readonly tickets = new Map<string, string>();
  private lastSweep: number | undefined;

  constructor(private readonly clock: Clock) {}

  /** The number of entries held — for tests. */
  get size(): number {
    return this.entries.size;
  }

  /** Registers `challenge` as pending for 5 minutes. A live entry past `pending` is left as it is. */
  begin(challenge: string, deviceLabel: string | null): void {
    const now = this.now();
    const live = this.live(challenge, now);
    if (live !== undefined && live.state !== 'pending') return;
    this.entries.set(challenge, { state: 'pending', expiresAt: now + HANDOFF_TTL_MS, deviceLabel });
  }

  /** Whether `challenge` still waits for Google's answer. */
  isPending(challenge: string): boolean {
    return this.live(challenge, this.now())?.state === 'pending';
  }

  /**
   * The installed iPhone app: Google answered, the browser must confirm. Returns the one-time ticket
   * of the confirm page; undefined when the challenge is not pending any more.
   */
  awaitConfirmation(challenge: string, identity: ConfirmIdentity): string | undefined {
    const entry = this.live(challenge, this.now());
    if (entry?.state !== 'pending') return undefined;
    const ticket = newSecret();
    const hash = sha256(ticket);
    this.entries.set(challenge, {
      state: 'awaiting',
      expiresAt: entry.expiresAt,
      deviceLabel: entry.deviceLabel,
      ticket: hash,
      identity,
    });
    this.tickets.set(hash.toString('hex'), challenge);
    return ticket;
  }

  /** What the confirm page shows; the ticket stays valid. Undefined when unknown, used or expired. */
  peekTicket(ticket: string): Confirmation | undefined {
    return this.confirmation(ticket, false);
  }

  /** The confirm answer: the ticket is used up (single use) and its confirmation returned. */
  takeTicket(ticket: string): Confirmation | undefined {
    return this.confirmation(ticket, true);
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
    this.forgetTicket(entry);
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
    if (entry !== undefined) this.forgetTicket(entry);
    this.entries.delete(challenge);
  }

  /**
   * The app's poll. Waiting (pending, awaiting) → `pending`. Parked → the session once, when the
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

  private confirmation(ticket: string, take: boolean): Confirmation | undefined {
    const now = this.now();
    const hash = sha256(ticket).toString('hex');
    const challenge = this.tickets.get(hash);
    if (challenge === undefined) return undefined;
    const entry = this.live(challenge, now);
    if (entry?.state !== 'awaiting') return undefined;
    if (take) {
      this.tickets.delete(hash);
      this.entries.set(challenge, { ...entry, ticket: undefined });
    }
    return { challenge, deviceLabel: entry.deviceLabel, identity: entry.identity };
  }

  private forgetTicket(entry: Entry): void {
    if (entry.state === 'awaiting' && entry.ticket !== undefined) {
      this.tickets.delete(entry.ticket.toString('hex'));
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
      this.forgetTicket(entry);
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
        this.forgetTicket(entry);
        this.entries.delete(challenge);
      }
    }
  }
}
