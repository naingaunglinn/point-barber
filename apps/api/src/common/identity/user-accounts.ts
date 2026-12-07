import type { SessionDto } from '@point/shared';

import type { Tx } from '../database/transaction-runner.js';

// The port `UserAccounts` (add-employee-management design D1 · ADR-001 rule 1): the `users` row of a
// person, which `auth` owns. `people` writes employees and needs the login user to change with them, but
// `auth` already imports `people`, so the token and the interface live here in `common/` and `auth`
// implements them — the way `GrantSource` is implemented by `people`. Every method takes the caller's
// `tx` and runs no transaction of its own.

/** `users.status` as the port reads and writes it (0 DISABLED · 1 ACTIVE · 2 INVITED). */
export type UserAccountStatus = 0 | 1 | 2;

export interface InvitedUserInput {
  /** Stored in lower case, whatever the case sent. */
  readonly email: string;
  /** The caller's user, or null when no one is signed in (a command). */
  readonly invitedBy: string | null;
  readonly now: Date;
}

export abstract class UserAccounts {
  /** A new INVITED user (`invited_at` = now); returns its id. A taken address violates `users.email`. */
  abstract createInvited(tx: Tx, input: InvitedUserInput): Promise<string>;

  /** The status of the user, or null when there is none. */
  abstract statusOf(tx: Tx, userId: string): Promise<UserAccountStatus | null>;

  /** Sets the status (the leaving flows set 0). */
  abstract setStatus(tx: Tx, userId: string, status: UserAccountStatus): Promise<void>;

  /** 1 ACTIVE when `activated_at` is set, otherwise 2 INVITED; returns the new status. */
  abstract reactivate(tx: Tx, userId: string): Promise<UserAccountStatus>;

  /** `invite_last_sent_at` = `at`. */
  abstract markInviteSent(tx: Tx, userId: string, at: Date): Promise<void>;

  /** An INVITED user becomes DISABLED (P1.EMP.14). */
  abstract cancelInvite(tx: Tx, userId: string): Promise<void>;

  /** The user's unrevoked sessions, newest `last_seen_at` first (P1.EMP.15); `is_current` is false here. */
  abstract sessionsOf(userId: string, currentSessionId: string | null): Promise<SessionDto[]>;

  /**
   * Revokes every unrevoked session of the user with `reason` and raises `auth.session_revoked` for each
   * after commit; writes no audit row (the caller writes one for the whole request). Returns the count.
   */
  abstract revokeAllSessions(
    tx: Tx,
    userId: string,
    reason: number,
    byUserId: string | null,
  ): Promise<number>;
}
