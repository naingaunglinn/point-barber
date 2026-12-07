import { Injectable } from '@nestjs/common';
import type { SessionDto } from '@point/shared';

import type { Tx } from '../database/transaction-runner.js';
import { type InvitedUserInput, type UserAccountStatus, UserAccounts } from './user-accounts.js';

/**
 * What `people` injects as `UserAccounts`. `auth` registers its implementation at start-up (`use`),
 * so `people` never imports `auth` (import-x/no-cycle) — the pattern of `RegisteredGrantSource`.
 */
@Injectable()
export class RegisteredUserAccounts extends UserAccounts {
  private accounts: UserAccounts | undefined;

  /** Called once by `auth` at start-up. */
  use(accounts: UserAccounts): void {
    if (this.accounts !== undefined) throw new Error('UserAccounts: registered twice');
    this.accounts = accounts;
  }

  /** Start-up check: a build without the auth module does not start. */
  assertComplete(): void {
    this.current();
  }

  override createInvited(tx: Tx, input: InvitedUserInput): Promise<string> {
    return this.current().createInvited(tx, input);
  }

  override statusOf(tx: Tx, userId: string): Promise<UserAccountStatus | null> {
    return this.current().statusOf(tx, userId);
  }

  override setStatus(tx: Tx, userId: string, status: UserAccountStatus): Promise<void> {
    return this.current().setStatus(tx, userId, status);
  }

  override reactivate(tx: Tx, userId: string): Promise<UserAccountStatus> {
    return this.current().reactivate(tx, userId);
  }

  override markInviteSent(tx: Tx, userId: string, at: Date): Promise<void> {
    return this.current().markInviteSent(tx, userId, at);
  }

  override cancelInvite(tx: Tx, userId: string): Promise<void> {
    return this.current().cancelInvite(tx, userId);
  }

  override sessionsOf(userId: string, currentSessionId: string | null): Promise<SessionDto[]> {
    return this.current().sessionsOf(userId, currentSessionId);
  }

  override revokeAllSessions(
    tx: Tx,
    userId: string,
    reason: number,
    byUserId: string | null,
  ): Promise<number> {
    return this.current().revokeAllSessions(tx, userId, reason, byUserId);
  }

  private current(): UserAccounts {
    if (this.accounts === undefined) {
      throw new Error('UserAccounts: nothing registered (the auth module is not loaded)');
    }
    return this.accounts;
  }
}
