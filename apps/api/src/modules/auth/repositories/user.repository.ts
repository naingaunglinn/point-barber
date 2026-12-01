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
    row: { readonly id: string; readonly email: string; readonly at: Date },
  ): Promise<void> {
    await tx.users.create({
      data: {
        id: row.id,
        email: row.email,
        status: UserStatus.INVITED,
        invited_at: row.at,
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
}
