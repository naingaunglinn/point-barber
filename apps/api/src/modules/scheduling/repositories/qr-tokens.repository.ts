import { Injectable } from '@nestjs/common';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The only writer of `branch_attendance_qr_tokens` (ADR-001 rule 1 · module map · add-attendance-clock
// design D1 / D2). Reads take any client; the writes take the caller's transaction, which holds the
// branch row lock (`lockBranch`) first, so two issues of one branch never meet the partial unique index
// `branch_attendance_qr_tokens_one_active`.

/** One token row; `token` is the secret itself (P5-RULE-17) — read it only where a poster needs it. */
export interface QrTokenRow {
  readonly id: string;
  readonly branch_id: string;
  readonly token: string;
  readonly created_by_user_id: string;
  readonly created_at: Date;
  readonly revoked_at: Date | null;
  readonly revoked_by_user_id: string | null;
}

/** What a scan needs: the token's branch and whether it is still active. */
export interface QrTokenLookup {
  readonly id: string;
  readonly branch_id: string;
  readonly revoked_at: Date | null;
}

const SELECT = {
  id: true,
  branch_id: true,
  token: true,
  created_by_user_id: true,
  created_at: true,
  revoked_at: true,
  revoked_by_user_id: true,
} as const;

@Injectable()
export class QrTokensRepository {
  /** Locks the branch row `FOR UPDATE` (design D2); false when no such branch exists. */
  async lockBranch(tx: Tx, branchId: string): Promise<boolean> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM branches WHERE id = ${branchId}::uuid FOR UPDATE`;
    return rows.length > 0;
  }

  /** True when a branch with this id exists (an id that is no branch answers 404). */
  async branchExists(db: Tx, branchId: string): Promise<boolean> {
    return (await db.branches.count({ where: { id: branchId } })) > 0;
  }

  /** The branch's tokens, newest first, at most `limit` (P5.QR.01 history — CG-PERF-02). */
  history(db: Tx, branchId: string, limit: number): Promise<QrTokenRow[]> {
    return db.branch_attendance_qr_tokens.findMany({
      where: { branch_id: branchId },
      orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
      take: limit,
      select: SELECT,
    });
  }

  /** The branch's active token, or null (at most one by the partial unique index). */
  async activeOf(db: Tx, branchId: string): Promise<QrTokenRow | null> {
    const rows = await db.branch_attendance_qr_tokens.findMany({
      where: { branch_id: branchId, revoked_at: null },
      take: 1,
      select: SELECT,
    });
    return rows[0] ?? null;
  }

  /** A token by its value, active or revoked — the clock-in's step 2 (D3). */
  findByToken(db: Tx, token: string): Promise<QrTokenLookup | null> {
    return db.branch_attendance_qr_tokens.findFirst({
      where: { token },
      select: { id: true, branch_id: true, revoked_at: true },
    });
  }

  /** Revokes the branch's active token; the number of rows changed (0 or 1). */
  async revokeActive(tx: Tx, branchId: string, userId: string, at: Date): Promise<number> {
    const result = await tx.branch_attendance_qr_tokens.updateMany({
      where: { branch_id: branchId, revoked_at: null },
      data: { revoked_at: at, revoked_by_user_id: userId },
    });
    return result.count;
  }

  async insert(
    tx: Tx,
    row: {
      id: string;
      branch_id: string;
      token: string;
      created_by_user_id: string;
      created_at: Date;
    },
  ): Promise<void> {
    await tx.branch_attendance_qr_tokens.create({ data: row });
  }
}
