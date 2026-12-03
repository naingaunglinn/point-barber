import { Injectable } from '@nestjs/common';
import { UserStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The `users` row a new employee gets (P1-RULE-14 · P1-RULE-02). `people` creates the employee and
// calls these two through the InvitedUsers registry that AuthModule fills (add-ci-guards design D5):
// `auth` owns the table. Both take the caller's `tx` — never a run of their own.
@Injectable()
export class UserRepository {
  /** An INVITED user: no sign-in yet, no audit row of its own (the caller emits `employee.create`). */
  async createInvited(
    tx: Tx,
    row: {
      readonly id: string;
      readonly email: string;
      readonly at: Date;
      /** The user who invited this one (UserAccounts.createInvited); absent for a command. */
      readonly invitedBy?: string | null;
    },
  ): Promise<void> {
    await tx.users.create({
      data: {
        id: row.id,
        email: row.email,
        status: UserStatus.INVITED,
        invited_at: row.at,
        ...(row.invitedBy === undefined ? {} : { invited_by_user_id: row.invitedBy }),
        created_at: row.at,
        updated_at: row.at,
      },
    });
  }

  /** Exactly that address in lower case — not an insensitive `equals`, whose ILIKE reads `_` / `%`. */
  async emailExists(tx: Tx, email: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM users WHERE lower(email) = lower(${email})`;
    return Number(rows[0]?.n ?? 0) > 0;
  }

  /** `users.status`, or null when the user does not exist. */
  async statusOf(tx: Tx, userId: string): Promise<number | null> {
    const row = await tx.users.findUnique({ where: { id: userId }, select: { status: true } });
    return row === null ? null : row.status;
  }

  /** The database's own `now()` stamps `updated_at`: the port passes no time for these two. */
  async setStatus(tx: Tx, userId: string, status: number): Promise<void> {
    await tx.$executeRaw`UPDATE users SET status = ${status}, updated_at = now() WHERE id = ${userId}::uuid`;
  }

  /** 1 ACTIVE when `activated_at` is set, otherwise 2 INVITED (P1.EMP.05); returns the new status. */
  async reactivate(tx: Tx, userId: string): Promise<number> {
    const rows = await tx.$queryRaw<{ status: number }[]>`
      UPDATE users
         SET status = CASE WHEN activated_at IS NULL THEN ${UserStatus.INVITED}::smallint ELSE ${UserStatus.ACTIVE}::smallint END,
             updated_at = now()
       WHERE id = ${userId}::uuid
      RETURNING status`;
    const row = rows[0];
    if (row === undefined) throw new Error(`reactivate: no user ${userId}`);
    return row.status;
  }

  async markInviteSent(tx: Tx, userId: string, at: Date): Promise<void> {
    await tx.users.update({
      where: { id: userId },
      data: { invite_last_sent_at: at, updated_at: at },
    });
  }

  /** Only an INVITED user changes: DISABLED (P1.EMP.14); the caller has checked the status. */
  async cancelInvite(tx: Tx, userId: string): Promise<void> {
    await tx.$executeRaw`
      UPDATE users SET status = ${UserStatus.DISABLED}, updated_at = now()
       WHERE id = ${userId}::uuid AND status = ${UserStatus.INVITED}`;
  }
}
