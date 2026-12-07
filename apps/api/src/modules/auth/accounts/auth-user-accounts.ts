import { Injectable } from '@nestjs/common';
import { RevokeReason, type SessionDto, UserStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import {
  type InvitedUserInput,
  type UserAccountStatus,
  UserAccounts,
} from '../../../common/identity/user-accounts.js';
import { UserRepository } from '../repositories/user.repository.js';
import { SessionService } from '../session/session.service.js';

const asStatus = (status: number): UserAccountStatus => {
  if (
    status === UserStatus.DISABLED ||
    status === UserStatus.ACTIVE ||
    status === UserStatus.INVITED
  ) {
    return status;
  }
  throw new Error(`users.status ${String(status)} is not 0, 1 or 2`);
};

/**
 * `auth`'s side of the port `UserAccounts` (design D1): the `users` row of an employee. AuthModule
 * registers it with the identity registry at start-up, so `people` imports only the port.
 */
@Injectable()
export class AuthUserAccounts extends UserAccounts {
  constructor(
    private readonly users: UserRepository,
    private readonly sessions: SessionService,
  ) {
    super();
  }

  override async createInvited(tx: Tx, input: InvitedUserInput): Promise<string> {
    const id = uuidV7(input.now.getTime());
    await this.users.createInvited(tx, {
      id,
      email: input.email.toLowerCase(),
      at: input.now,
      invitedBy: input.invitedBy,
    });
    return id;
  }

  override async statusOf(tx: Tx, userId: string): Promise<UserAccountStatus | null> {
    const status = await this.users.statusOf(tx, userId);
    return status === null ? null : asStatus(status);
  }

  override setStatus(tx: Tx, userId: string, status: UserAccountStatus): Promise<void> {
    return this.users.setStatus(tx, userId, status);
  }

  override async reactivate(tx: Tx, userId: string): Promise<UserAccountStatus> {
    return asStatus(await this.users.reactivate(tx, userId));
  }

  override markInviteSent(tx: Tx, userId: string, at: Date): Promise<void> {
    return this.users.markInviteSent(tx, userId, at);
  }

  override cancelInvite(tx: Tx, userId: string): Promise<void> {
    return this.users.cancelInvite(tx, userId);
  }

  override sessionsOf(userId: string, currentSessionId: string | null): Promise<SessionDto[]> {
    return this.sessions.list(userId, currentSessionId);
  }

  override revokeAllSessions(
    tx: Tx,
    userId: string,
    reason: number,
    byUserId: string | null,
  ): Promise<number> {
    return this.sessions.revokeAllForUser(tx, userId, reason as RevokeReason, byUserId, {
      audit: false,
    });
  }
}
