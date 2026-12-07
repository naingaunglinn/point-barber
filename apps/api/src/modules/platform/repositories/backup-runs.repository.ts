import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { Prisma } from '../../../generated/prisma/client.js';

// The `backup_runs` table (DB Part 8 · add-backup-restore design D1): the only code that touches it. Every
// read is bounded (CG-PERF-02): the list takes `limit + 1`, the summary is four scalar subqueries on the
// index (kind, started_at), one row each.

export interface BackupRunRow {
  readonly id: string;
  readonly kind: number;
  readonly status: number;
  readonly started_at: Date;
  readonly finished_at: Date | null;
  readonly size_bytes: number | null;
  readonly location: string | null;
  readonly checksum: string | null;
  readonly error_message: string | null;
  readonly performed_by_user_id: string | null;
  readonly reason: string | null;
  readonly notified_at: Date | null;
}

export interface BackupListFilter {
  readonly kinds: readonly number[];
  readonly statuses: readonly number[];
  /** Instants: `from` is the start of the first Myanmar day, `to` the start of the day after the last. */
  readonly from?: Date;
  readonly to?: Date;
  /** The id of the last row of the previous page. */
  readonly after?: string;
  readonly take: number;
}

/** A new run (P8.BAK.03 inserts kind 4, P8.INT.01 kind 1 – 3); status is always RUNNING. */
export interface BackupRunInsert {
  readonly id: string;
  readonly kind: number;
  readonly started_at: Date;
  readonly location: string | null;
  readonly performed_by_user_id: string | null;
  readonly reason: string | null;
}

/** The end of a run (P8.INT.02, and a cancel as FAILED). `undefined` keeps the stored value. */
export interface BackupRunFinish {
  readonly status: number;
  readonly finished_at: Date;
  readonly size_bytes?: number;
  readonly location?: string;
  readonly checksum?: string;
  readonly error_message: string | null;
}

export interface BackupSummaryRow {
  readonly last_daily_success_at: Date | null;
  readonly last_weekly_success_at: Date | null;
  readonly last_restore_test_at: Date | null;
  readonly last_restore_test_status: number | null;
  readonly pending_restore_id: string | null;
}

type RawRun = Omit<BackupRunRow, 'size_bytes'> & { size_bytes: bigint | number | null };

const COLUMNS = Prisma.sql`id, kind, status, started_at, finished_at, size_bytes, location, checksum,
  error_message, performed_by_user_id, reason, notified_at`;

const rowOf = (row: RawRun): BackupRunRow => ({
  ...row,
  size_bytes: row.size_bytes === null ? null : Number(row.size_bytes),
});

@Injectable()
export class BackupRunsRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db(): Tx {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  /** Newest first by `started_at` then `id`, at most `take` rows (keyset on the two). */
  async list(filter: BackupListFilter): Promise<BackupRunRow[]> {
    const where: Prisma.Sql[] = [];
    if (filter.kinds.length > 0) where.push(Prisma.sql`kind = ANY(${[...filter.kinds]}::int[])`);
    if (filter.statuses.length > 0) {
      where.push(Prisma.sql`status = ANY(${[...filter.statuses]}::int[])`);
    }
    if (filter.from !== undefined) where.push(Prisma.sql`started_at >= ${filter.from}`);
    if (filter.to !== undefined) where.push(Prisma.sql`started_at < ${filter.to}`);
    if (filter.after !== undefined) {
      where.push(Prisma.sql`(started_at, id) < (
        SELECT started_at, id FROM backup_runs WHERE id = ${filter.after}::uuid)`);
    }
    const clause =
      where.length === 0 ? Prisma.empty : Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}`;
    const rows = await this.db.$queryRaw<RawRun[]>`
      SELECT ${COLUMNS} FROM backup_runs ${clause}
      ORDER BY started_at DESC, id DESC LIMIT ${filter.take}`;
    return rows.map(rowOf);
  }

  async find(id: string): Promise<BackupRunRow | null> {
    const rows = await this.db.$queryRaw<RawRun[]>`
      SELECT ${COLUMNS} FROM backup_runs WHERE id = ${id}::uuid LIMIT 1`;
    return rows[0] === undefined ? null : rowOf(rows[0]);
  }

  /** The four aggregates of the list's `summary` in one statement (P8.BAK.01). */
  async summary(db: Tx = this.db): Promise<BackupSummaryRow> {
    const rows = await db.$queryRaw<BackupSummaryRow[]>`
      SELECT
        (SELECT max(finished_at) FROM backup_runs WHERE kind = 1 AND status = 2) AS last_daily_success_at,
        (SELECT max(finished_at) FROM backup_runs WHERE kind = 2 AND status = 2) AS last_weekly_success_at,
        (SELECT started_at FROM backup_runs WHERE kind = 3
           ORDER BY started_at DESC, id DESC LIMIT 1) AS last_restore_test_at,
        (SELECT status::int FROM backup_runs WHERE kind = 3
           ORDER BY started_at DESC, id DESC LIMIT 1) AS last_restore_test_status,
        (SELECT id FROM backup_runs WHERE kind = 4 AND status = 1
           ORDER BY started_at DESC, id DESC LIMIT 1) AS pending_restore_id`;
    const row = rows[0];
    if (row === undefined) throw new Error('BackupRunsRepository.summary: no row');
    return row;
  }

  /**
   * Runs of kind 1 – 3 with status FAILED that started after the newest SUCCESS DAILY (every one when
   * there is none); a FAILED kind 4 is not counted (reading 23).
   */
  async failedSinceLastDaily(db: Tx = this.db): Promise<number> {
    const rows = await db.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS count FROM backup_runs
      WHERE kind IN (1, 2, 3) AND status = 3
        AND started_at > coalesce(
          (SELECT max(started_at) FROM backup_runs WHERE kind = 1 AND status = 2), '-infinity'::timestamptz)`;
    return rows[0]?.count ?? 0;
  }

  /** The run row `FOR UPDATE` (after the restore lock, API-IDEM-06); null when there is none. */
  async lockById(id: string): Promise<BackupRunRow | null> {
    const rows = await this.db.$queryRaw<RawRun[]>`
      SELECT ${COLUMNS} FROM backup_runs WHERE id = ${id}::uuid FOR UPDATE`;
    return rows[0] === undefined ? null : rowOf(rows[0]);
  }

  /** The id of the RUNNING restore (kind 4), if any (P8-RULE-10). */
  async pendingRestore(db: Tx = this.db): Promise<string | null> {
    const rows = await db.$queryRaw<{ id: string }[]>`
      SELECT id FROM backup_runs WHERE kind = 4 AND status = 1
      ORDER BY started_at DESC, id DESC LIMIT 1`;
    return rows[0]?.id ?? null;
  }

  /** Inserts a RUNNING run; false when the id exists already (the sidecar's repeat). */
  async insert(run: BackupRunInsert): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      INSERT INTO backup_runs (id, kind, status, started_at, location, performed_by_user_id, reason)
      VALUES (${run.id}::uuid, ${run.kind}::smallint, 1::smallint, ${run.started_at},
              ${run.location}, ${run.performed_by_user_id}::uuid, ${run.reason})
      ON CONFLICT (id) DO NOTHING
      RETURNING id`;
    return rows.length === 1;
  }

  /** Ends a run that the caller has locked and found RUNNING. */
  async finish(id: string, end: BackupRunFinish): Promise<void> {
    await this.db.$executeRaw`
      UPDATE backup_runs SET status = ${end.status}::smallint, finished_at = ${end.finished_at},
        size_bytes = coalesce(${end.size_bytes ?? null}::bigint, size_bytes),
        location = coalesce(${end.location ?? null}, location),
        checksum = coalesce(${end.checksum ?? null}, checksum),
        error_message = ${end.error_message}
      WHERE id = ${id}::uuid`;
  }
}
