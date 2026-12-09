import { PayrollRunStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { ReportColumn } from '@point/shared';
import type { TableSpec } from '../../platform/index.js';

// The as-of balance of receivables (add-reports-operations design D3 item 4 · owner OP-M4 = A · the PF4 rule of
// add-payroll-finalize-pay D-text, owner PF4 = A): receivables issued on or before the end of `asOf` (Myanmar
// date) and not CANCELLED; `repaid` = the ADVANCE / LOAN payroll lines of runs in status 3 – 5 with
// `period_end ≤ asOf`, plus the cash repayments received up to the end of `asOf`; `balance` = principal − repaid,
// never below 0. The current-balance read (`ReceivableReads`) is untouched. One statement, read-only.

/** The rows of the report's `receivables` table: `id`, `employee`, `kind`, `issued_at`, `principal`, `repaid`, `balance`. */
export function receivablesAsOf(
  asOf: string,
  employeeIds: readonly string[] | undefined,
): Prisma.Sql {
  const employees =
    employeeIds === undefined || employeeIds.length === 0
      ? Prisma.sql`TRUE`
      : Prisma.sql`er.employee_id = ANY(${[...employeeIds]}::uuid[])`;
  const finalStatuses = [
    PayrollRunStatus.FINALIZED,
    PayrollRunStatus.PUBLISHED,
    PayrollRunStatus.PAID,
  ];
  return Prisma.sql`
    SELECT er.id, jsonb_build_object('id', e.id, 'name_mm', e.name_mm, 'name_en', e.name_en) AS employee,
      er.kind, er.issued_at, er.principal_amount AS principal,
      (COALESCE(ded.total, 0) + COALESCE(cash.total, 0))::bigint AS repaid,
      GREATEST(er.principal_amount - COALESCE(ded.total, 0) - COALESCE(cash.total, 0), 0)::bigint AS balance
    FROM employee_receivables er
    JOIN employees e ON e.id = er.employee_id
    LEFT JOIN LATERAL (
      SELECT SUM(pl.amount) AS total
      FROM payroll_lines pl
      JOIN payroll_entries pe ON pe.id = pl.payroll_entry_id
      JOIN payroll_runs r ON r.id = pe.payroll_run_id
      WHERE pl.employee_receivable_id = er.id
        AND r.status = ANY(${finalStatuses}::smallint[]) AND r.period_end <= ${asOf}::date
    ) ded ON TRUE
    LEFT JOIN LATERAL (
      SELECT SUM(rr.amount) AS total
      FROM employee_receivable_repayments rr
      WHERE rr.employee_receivable_id = er.id AND rr.payroll_line_id IS NULL
        AND rr.received_at < ((${asOf}::date + 1)::timestamp AT TIME ZONE 'Asia/Yangon')
    ) cash ON TRUE
    WHERE er.status <> 0
      AND er.issued_at < ((${asOf}::date + 1)::timestamp AT TIME ZONE 'Asia/Yangon')
      AND ${employees}`;
}

/** Σ balance of the receivables of `receivablesAsOf` (the report member `receivables_balance_amount`). */
export async function receivablesBalanceAsOf(
  db: Tx,
  asOf: string,
  employeeIds: readonly string[] | undefined,
): Promise<bigint> {
  const rows = await db.$queryRaw<{ total: bigint }[]>`
    WITH rows AS (${receivablesAsOf(asOf, employeeIds)}) SELECT COALESCE(SUM(balance), 0)::bigint AS total FROM rows`;
  return rows[0]?.total ?? 0n;
}

/** The `receivables` detail table: newest `issued_at` first, with the totals of the filtered rows. */
export function receivablesTable(
  asOf: string,
  employeeIds: readonly string[] | undefined,
  columns: readonly ReportColumn[],
): TableSpec {
  return {
    key: 'receivables',
    columns,
    source: receivablesAsOf(asOf, employeeIds),
    sorts: { issued_at: { column: 'issued_at', type: 'timestamptz' } },
    allowed: ['-issued_at'],
    totals: Prisma.sql`SELECT COALESCE(SUM(principal), 0)::bigint AS principal,
      COALESCE(SUM(repaid), 0)::bigint AS repaid, COALESCE(SUM(balance), 0)::bigint AS balance FROM rows`,
  };
}
