import { Injectable } from '@nestjs/common';
import { DailyClosingStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The closing rows of a branch-day (Part 7 — the cash-closing module owns daily_closings). The day
// locks and the CLOSED read live here; the writes of close and reopen come with add-daily-closing A4.

export interface ClosedRow {
  readonly closed_at: Date;
  readonly closed_by_user_id: string;
}

/** The key of a branch-day in a set of days (`closedKeys`). */
export const dayKeyOf = (branchId: string, businessDate: string): string =>
  `${branchId}:${businessDate}`;

const dayKey = (branchId: string, businessDate: string): string =>
  `day:${branchId}:${businessDate}`;

@Injectable()
export class DailyClosingsRepository {
  /**
   * The shared day lock (P7-RULE-02): `pg_advisory_xact_lock_shared(hashtextextended('day:' ||
   * branch_id || ':' || business_date, 0))`, held to commit, so a close cannot slip in between a
   * writer's check and its write. The exclusive form is `lockDayExclusive`, the close's and the reopen's.
   */
  async lockDayShared(tx: Tx, branchId: string, businessDate: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${dayKey(branchId, businessDate)}, 0))`;
  }

  /**
   * The exclusive day lock (P7-RULE-02 · add-daily-closing task 1.10): `pg_advisory_xact_lock(
   * hashtextextended('day:' || branch_id || ':' || business_date, 0))` — the same key as the shared lock,
   * held to commit. It waits for every writer that holds the shared lock of the branch-day, and every
   * `assertOpen` of that branch-day waits for it.
   */
  async lockDayExclusive(tx: Tx, branchId: string, businessDate: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${dayKey(branchId, businessDate)}, 0))`;
  }

  /** The closing of a CLOSED branch-day; null for an OPEN day or a day without a row. */
  async closedRow(db: Tx, branchId: string, businessDate: string): Promise<ClosedRow | null> {
    const row = await db.daily_closings.findUnique({
      where: {
        branch_id_business_date: {
          branch_id: branchId,
          business_date: new Date(`${businessDate}T00:00:00Z`),
        },
      },
      select: { status: true, closed_at: true, closed_by_user_id: true },
    });
    if (row?.status !== DailyClosingStatus.CLOSED) return null;
    // daily_closings_status_fields_chk: a CLOSED row has both.
    if (row.closed_at === null || row.closed_by_user_id === null) {
      throw new Error('A CLOSED daily_closings row without closed_at / closed_by_user_id');
    }
    return { closed_at: row.closed_at, closed_by_user_id: row.closed_by_user_id };
  }

  /** The CLOSED ones of the branch-days, as `<branch_id>:<business_date>` keys, in one statement. */
  async closedKeys(
    db: Tx,
    days: readonly { readonly branch_id: string; readonly business_date: string }[],
  ): Promise<ReadonlySet<string>> {
    if (days.length === 0) return new Set();
    const rows = await db.$queryRaw<{ branch_id: string; business_date: string }[]>`
      SELECT d.branch_id::text AS branch_id, to_char(d.business_date, 'YYYY-MM-DD') AS business_date
      FROM daily_closings d
      JOIN unnest(${days.map((day) => day.branch_id)}::uuid[], ${days.map((day) => day.business_date)}::date[])
        AS p(branch_id, business_date)
        ON p.branch_id = d.branch_id AND p.business_date = d.business_date
      WHERE d.status = ${DailyClosingStatus.CLOSED}`;
    return new Set(rows.map((row) => dayKeyOf(row.branch_id, row.business_date)));
  }

  /**
   * The branch-days of the range with a cash out or a cash return that is not cancelled and no CLOSED closing row,
   * in one statement (provisional body of `DailyClosings.openDays` — design D10; row 44 replaces it).
   */
  openDays(
    db: Tx,
    branchIds: readonly string[],
    from: string,
    to: string,
  ): Promise<{ branch_id: string; business_date: string }[]> {
    return db.$queryRaw<{ branch_id: string; business_date: string }[]>`
      SELECT p.branch_id::text AS branch_id, to_char(p.business_date, 'YYYY-MM-DD') AS business_date
      FROM (
        SELECT branch_id, business_date FROM cash_outs
        WHERE cancelled_at IS NULL AND branch_id = ANY(${[...branchIds]}::uuid[])
          AND business_date BETWEEN ${from}::date AND ${to}::date
        UNION
        SELECT branch_id, business_date FROM cash_returns
        WHERE cancelled_at IS NULL AND branch_id = ANY(${[...branchIds]}::uuid[])
          AND business_date BETWEEN ${from}::date AND ${to}::date
      ) p
      WHERE NOT EXISTS (
        SELECT 1 FROM daily_closings d
        WHERE d.branch_id = p.branch_id AND d.business_date = p.business_date
          AND d.status = ${DailyClosingStatus.CLOSED}
      )
      ORDER BY p.branch_id, p.business_date`;
  }
}
