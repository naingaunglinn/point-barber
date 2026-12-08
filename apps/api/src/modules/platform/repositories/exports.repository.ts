import { Injectable } from '@nestjs/common';
import { type ExportFormat, type ExportKind, type ExportSize, businessDateOf } from '@point/shared';

import type { Prisma } from '../../../generated/prisma/client.js';
import type { Tx } from '../../../common/database/transaction-runner.js';

// The table `exports` (add-data-export task 1.6 · design D5 / D6 · DB Part 8 v1.3): one row per accepted
// background export. `kind`, `format` and `size` are the smallint codes of `ExportKind`, `ExportFormat` and
// `ExportSize` (CHECKs `exports_kind_chk`, `exports_format_chk`, `exports_size_chk`).
// The write repository of the module; the 24-hour clock of the reads is applied by `ExportJobs` (part B).

export interface ExportRow {
  readonly id: string;
  readonly requested_by_user_id: string;
  readonly kind: ExportKind;
  readonly key: string | null;
  readonly format: ExportFormat;
  /** What the user typed in the screen's filters. */
  readonly query: Readonly<Record<string, unknown>>;
  readonly branch_id: string | null;
  /** A poster's page; null for a list or a report. */
  readonly size: ExportSize | null;
  readonly language: 1 | 2;
  /** The count of the request; null for a poster. */
  readonly row_count: number | null;
  /** The numeric context of a failed export's code; numbers only. */
  readonly error_params: Readonly<Record<string, number>> | null;
  readonly requested_at: Date;
  /** The Myanmar date of `requested_at` as `YYYY-MM-DD`: the date of the file name. */
  readonly business_date: string;
  readonly created_at: Date;
}

export type NewExport = Omit<ExportRow, 'created_at' | 'error_params'>;

type Stored = Prisma.exportsGetPayload<object>;

function toRow(row: Stored): ExportRow {
  return {
    id: row.id,
    requested_by_user_id: row.requested_by_user_id,
    kind: row.kind as ExportKind,
    key: row.key,
    format: row.format as ExportFormat,
    query: row.query as Record<string, unknown>,
    branch_id: row.branch_id,
    size: row.size as ExportSize | null,
    language: row.language as 1 | 2,
    row_count: row.row_count,
    error_params: row.error_params as Record<string, number> | null,
    requested_at: row.requested_at,
    // A `date` column is read at UTC midnight, which is 06:30 of the same Myanmar date.
    business_date: businessDateOf(row.business_date),
    created_at: row.created_at,
  };
}

/** The user and employee of a requester, as the request and the job need them (reads only). */
export interface Requester {
  readonly user_status: number;
  readonly ui_language: number | null;
  readonly employee_id: string;
  readonly employee_status: number;
  readonly company_id: string;
}

@Injectable()
export class ExportsRepository {
  /** The user and its employee, or null when either is missing. */
  async requesterOf(tx: Tx, userId: string): Promise<Requester | null> {
    const user = await tx.users.findUnique({
      where: { id: userId },
      select: {
        status: true,
        ui_language: true,
        employees: { select: { id: true, status: true, company_id: true } },
      },
    });
    const employee = user?.employees;
    if (user === null || user === undefined || employee === null || employee === undefined) {
      return null;
    }
    return {
      user_status: user.status,
      ui_language: user.ui_language,
      employee_id: employee.id,
      employee_status: employee.status,
      company_id: employee.company_id,
    };
  }

  async insert(tx: Tx, row: NewExport, createdAt: Date): Promise<ExportRow> {
    const stored = await tx.exports.create({
      data: {
        ...row,
        query: row.query as Prisma.InputJsonObject,
        business_date: new Date(`${row.business_date}T00:00:00Z`),
        created_at: createdAt,
      },
    });
    return toRow(stored);
  }

  /** The row of `id` requested by `userId`, or null (another user's export is "not found"). */
  async findOf(tx: Tx, id: string, userId: string): Promise<ExportRow | null> {
    const row = await tx.exports.findFirst({ where: { id, requested_by_user_id: userId } });
    return row === null ? null : toRow(row);
  }

  /** The row of `id` whoever asked: for the job, which re-checks the requester's rights itself. */
  async findById(tx: Tx, id: string): Promise<ExportRow | null> {
    const row = await tx.exports.findUnique({ where: { id } });
    return row === null ? null : toRow(row);
  }

  /** The rows of `ids` (at most 100), in one query. */
  async findByIds(tx: Tx, ids: readonly string[]): Promise<ExportRow[]> {
    if (ids.length === 0) return [];
    const rows = await tx.exports.findMany({ where: { id: { in: [...ids] } }, take: ids.length });
    return rows.map(toRow);
  }

  /** Stores the numeric context of a failed export (design D9). */
  async setErrorParams(
    tx: Tx,
    id: string,
    params: Readonly<Record<string, number>>,
  ): Promise<void> {
    await tx.exports.update({ where: { id }, data: { error_params: params } });
  }

  /**
   * `exports.purge` step 3 (design D6 · task 3.8): deletes the rows whose instant has passed, by the one clock
   * of the reads - the live file's `uploaded_at`, else `created_at`, older than `cutoff` (exactly 24 h stays).
   * Run after the files went, so a purged file's row has no live attachment left and counts from `created_at`.
   * A row whose job is running is never deleted. Returns the number of rows.
   */
  async deleteExpired(tx: Tx, cutoff: Date): Promise<number> {
    // hard-delete: P8-RULE-18 / D-DB-12 amended (EX9 = B) - the row goes with its file at exports.purge
    const rows = await tx.$queryRaw<{ id: string }[]>`DELETE FROM exports e
      WHERE COALESCE(
              (SELECT max(a.uploaded_at) FROM attachments a
               WHERE a.entity_type = 'exports' AND a.entity_id = e.id AND a.deleted_at IS NULL),
              e.created_at) < ${cutoff}
        AND NOT EXISTS (
              SELECT 1 FROM pgboss.job j
              WHERE j.name = 'export.run' AND j.id = e.id AND j.state = 'active')
      RETURNING e.id`;
    return rows.length;
  }

  /** Deletes the rows created before `before` (the clock of `exports.purge`); returns the count. */
  async deleteBefore(tx: Tx, before: Date): Promise<number> {
    // hard-delete: P8-RULE-18 / D-DB-12 amended (EX9 = B) - the row goes with its file at exports.purge
    const { count } = await tx.exports.deleteMany({ where: { created_at: { lt: before } } });
    return count;
  }
}
