import { Injectable } from '@nestjs/common';
import { type Mmk, PayrollRunStatus, businessDateOf } from '@point/shared';

import { PrismaService } from '../../../common/database/prisma.service.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { TransactionScope } from '../../../common/database/transaction-scope.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The tables employee_receivables and employee_receivable_repayments (DB Part 5 v1.2 — the payroll
// module writes both: ADR-001 rule 1 · add-receivables design D1 / D3). PR A2 holds the reads, the two
// sums of the balance and the plain insert / update that the writes of A3 – A5 use.

// A DATE column arrives as UTC midnight; its calendar day is the business date (CG-TIME-02).
const dateOf = (value: Date): string => businessDateOf(value);
const dateColumn = (value: string | null): Date | null =>
  value === null ? null : new Date(`${value}T00:00:00.000Z`);

export interface ReceivableRow {
  readonly id: string;
  readonly employee_id: string;
  readonly kind: number;
  readonly principal_amount: Mmk;
  readonly installment_amount: Mmk | null;
  readonly repayment_start_date: string | null;
  readonly issued_at: Date;
  readonly issued_by_user_id: string;
  readonly cash_out_id: string | null;
  readonly status: number;
  readonly settled_at: Date | null;
  readonly reason: string | null;
  readonly updated_at: Date;
}

export interface RepaymentRow {
  readonly id: string;
  readonly employee_receivable_id: string;
  readonly amount: Mmk;
  readonly received_at: Date | null;
  readonly received_by_user_id: string | null;
  readonly note: string | null;
  readonly created_at: Date;
  /** Set for a payroll repayment: the run of its payroll line and that run's `period_start`. */
  readonly run_id: string | null;
  readonly period_start: string | null;
}

/** The two sums of the balance of one receivable (design D3). */
export interface ReceivableSums {
  readonly repaid_amount: Mmk;
  readonly pending_deduction_amount: Mmk;
}

export interface ReceivableFilter {
  readonly employee_id?: string;
  readonly kind?: number;
  readonly statuses: readonly number[];
  /** The id after which the page continues (the cursor). */
  readonly after?: string;
  readonly take: number;
}

export interface ReceivableInsert {
  readonly id: string;
  readonly client_request_id: string | null;
  readonly employee_id: string;
  readonly kind: number;
  readonly principal_amount: Mmk;
  readonly installment_amount: Mmk | null;
  readonly repayment_start_date: string | null;
  readonly issued_at: Date;
  readonly issued_by_user_id: string;
  readonly cash_out_id: string | null;
  readonly reason: string | null;
  readonly now: Date;
}

export interface RepaymentInsert {
  readonly id: string;
  readonly client_request_id: string;
  readonly employee_receivable_id: string;
  readonly amount: Mmk;
  readonly received_at: Date;
  readonly received_by_user_id: string;
  readonly note: string | null;
  readonly now: Date;
}

export interface ReceivableChange {
  readonly installment_amount?: Mmk | null;
  readonly repayment_start_date?: string | null;
  readonly reason?: string | null;
  readonly status?: number;
  readonly settled_at?: Date | null;
  readonly now: Date;
}

interface StoredReceivable {
  id: string;
  employee_id: string;
  kind: number;
  principal_amount: bigint;
  installment_amount: bigint | null;
  repayment_start_date: Date | null;
  issued_at: Date;
  issued_by_user_id: string;
  cash_out_id: string | null;
  status: number;
  settled_at: Date | null;
  reason: string | null;
  updated_at: Date;
}

const rowOf = (row: StoredReceivable): ReceivableRow => ({
  id: row.id,
  employee_id: row.employee_id,
  kind: row.kind,
  principal_amount: row.principal_amount as Mmk,
  installment_amount: row.installment_amount as Mmk | null,
  repayment_start_date: row.repayment_start_date === null ? null : dateOf(row.repayment_start_date),
  issued_at: row.issued_at,
  issued_by_user_id: row.issued_by_user_id,
  cash_out_id: row.cash_out_id,
  status: row.status,
  settled_at: row.settled_at,
  reason: row.reason,
  updated_at: row.updated_at,
});

/** Newest first: `issued_at` descending, then `id` descending (P5.RCV.01). */
const NEWEST_FIRST = [{ issued_at: 'desc' as const }, { id: 'desc' as const }];

const ZERO = 0n as Mmk;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class ReceivablesRepository {
  constructor(private readonly prisma: PrismaService) {}

  private get db(): Tx {
    return TransactionScope.current()?.tx ?? this.prisma;
  }

  /** One page of the list: `take` rows after the cursor, newest first. */
  async findPage(filter: ReceivableFilter): Promise<ReceivableRow[]> {
    const rows = await this.db.employee_receivables.findMany({
      where: {
        status: { in: [...filter.statuses] },
        ...(filter.employee_id === undefined ? {} : { employee_id: filter.employee_id }),
        ...(filter.kind === undefined ? {} : { kind: filter.kind }),
      },
      orderBy: NEWEST_FIRST,
      ...(filter.after === undefined ? {} : { cursor: { id: filter.after }, skip: 1 }),
      take: filter.take,
    });
    return rows.map(rowOf);
  }

  /** Every receivable of one employee, any status, newest first (a ceiling read — CG-PERF-02). */
  async findOfEmployee(employeeId: string): Promise<ReceivableRow[]> {
    const rows = await this.db.employee_receivables.findMany({
      where: { employee_id: employeeId },
      orderBy: NEWEST_FIRST,
      take: READ_ROW_CEILING + 1,
    });
    return assertWithinCeiling(rows, 'ReceivablesRepository.findOfEmployee').map(rowOf);
  }

  async findById(id: string, db: Tx = this.db): Promise<ReceivableRow | null> {
    const row = await db.employee_receivables.findUnique({ where: { id } });
    return row === null ? null : rowOf(row);
  }

  /** The row held `FOR UPDATE` — the one lock of every receivable write (design D1). */
  async findForUpdate(tx: Tx, id: string): Promise<ReceivableRow | null> {
    if (!UUID.test(id)) return null;
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM employee_receivables WHERE id = ${id}::uuid FOR UPDATE`;
    return locked.length === 0 ? null : this.findById(id, tx);
  }

  /**
   * The repayment sums and the pending sums of a set of ids — two statements whatever the number of
   * ids (design D3). Pending = the ADVANCE / LOAN lines of FINALIZED / PUBLISHED runs that have no
   * repayment row yet. A receivable with neither has zeros.
   */
  async sums(db: Tx, ids: readonly string[]): Promise<Map<string, ReceivableSums>> {
    const result = new Map<string, ReceivableSums>(
      ids.map((id) => [id, { repaid_amount: ZERO, pending_deduction_amount: ZERO }]),
    );
    if (ids.length === 0) return result;
    const list = [...ids];
    const repaid = await db.$queryRaw<{ id: string; total: bigint }[]>`
      SELECT employee_receivable_id AS id, SUM(amount)::bigint AS total
      FROM employee_receivable_repayments
      WHERE employee_receivable_id = ANY(${list}::uuid[])
      GROUP BY 1`;
    const pending = await db.$queryRaw<{ id: string; total: bigint }[]>`
      SELECT pl.employee_receivable_id AS id, SUM(pl.amount)::bigint AS total
      FROM payroll_lines pl
      JOIN payroll_entries pe ON pe.id = pl.payroll_entry_id
      JOIN payroll_runs r ON r.id = pe.payroll_run_id
      WHERE pl.employee_receivable_id = ANY(${list}::uuid[])
        AND r.status IN (${PayrollRunStatus.FINALIZED}, ${PayrollRunStatus.PUBLISHED})
        AND NOT EXISTS (
          SELECT 1 FROM employee_receivable_repayments rr WHERE rr.payroll_line_id = pl.id)
      GROUP BY 1`;
    for (const row of repaid) {
      const sum = result.get(row.id);
      if (sum !== undefined) result.set(row.id, { ...sum, repaid_amount: row.total as Mmk });
    }
    for (const row of pending) {
      const sum = result.get(row.id);
      if (sum !== undefined) {
        result.set(row.id, { ...sum, pending_deduction_amount: row.total as Mmk });
      }
    }
    return result;
  }

  /** The repayments of a set of receivables: `created_at`, then id; a ceiling read (CG-PERF-02). */
  async repaymentsOf(db: Tx, ids: readonly string[]): Promise<RepaymentRow[]> {
    if (ids.length === 0) return [];
    const rows = await db.employee_receivable_repayments.findMany({
      where: { employee_receivable_id: { in: [...ids] } },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
      take: READ_ROW_CEILING + 1,
      include: {
        payroll_lines: {
          select: {
            payroll_entries: {
              select: { payroll_run_id: true, payroll_runs: { select: { period_start: true } } },
            },
          },
        },
      },
    });
    return assertWithinCeiling(rows, 'ReceivablesRepository.repaymentsOf').map((row) => {
      const entry = row.payroll_lines?.payroll_entries;
      return {
        id: row.id,
        employee_receivable_id: row.employee_receivable_id,
        amount: row.amount as Mmk,
        received_at: row.received_at,
        received_by_user_id: row.received_by_user_id,
        note: row.note,
        created_at: row.created_at,
        run_id: entry?.payroll_run_id ?? null,
        period_start: entry === undefined ? null : dateOf(entry.payroll_runs.period_start),
      };
    });
  }

  async insert(tx: Tx, receivable: ReceivableInsert): Promise<ReceivableRow> {
    const row = await tx.employee_receivables.create({
      data: {
        id: receivable.id,
        client_request_id: receivable.client_request_id,
        employee_id: receivable.employee_id,
        kind: receivable.kind,
        principal_amount: receivable.principal_amount,
        installment_amount: receivable.installment_amount,
        repayment_start_date: dateColumn(receivable.repayment_start_date),
        issued_at: receivable.issued_at,
        issued_by_user_id: receivable.issued_by_user_id,
        cash_out_id: receivable.cash_out_id,
        reason: receivable.reason,
        created_at: receivable.now,
        updated_at: receivable.now,
      },
    });
    return rowOf(row);
  }

  /** The receivable an `Idempotency-Key` created, if any (API-IDEM-01). */
  async findByClientRequestId(tx: Tx, key: string): Promise<ReceivableRow | null> {
    const row = await tx.employee_receivables.findUnique({ where: { client_request_id: key } });
    return row === null ? null : rowOf(row);
  }

  /** The cash repayment an `Idempotency-Key` created, if any. */
  async findRepaymentByKey(
    tx: Tx,
    key: string,
  ): Promise<{ employee_receivable_id: string; amount: Mmk } | null> {
    const row = await tx.employee_receivable_repayments.findUnique({
      where: { client_request_id: key },
      select: { employee_receivable_id: true, amount: true },
    });
    return row === null ? null : { ...row, amount: row.amount as Mmk };
  }

  /** One cash repayment row: no payroll line, `received_by_user_id` = the caller (P5.RCV.05). */
  async insertRepayment(tx: Tx, repayment: RepaymentInsert): Promise<void> {
    await tx.employee_receivable_repayments.create({
      data: {
        id: repayment.id,
        client_request_id: repayment.client_request_id,
        employee_receivable_id: repayment.employee_receivable_id,
        amount: repayment.amount,
        received_at: repayment.received_at,
        received_by_user_id: repayment.received_by_user_id,
        note: repayment.note,
        created_at: repayment.now,
      },
    });
  }

  /** Writes only the members given, and moves `updated_at` to `now`. */
  async update(tx: Tx, id: string, change: ReceivableChange): Promise<ReceivableRow> {
    const row = await tx.employee_receivables.update({
      where: { id },
      data: {
        ...(change.installment_amount === undefined
          ? {}
          : { installment_amount: change.installment_amount }),
        ...(change.repayment_start_date === undefined
          ? {}
          : { repayment_start_date: dateColumn(change.repayment_start_date) }),
        ...(change.reason === undefined ? {} : { reason: change.reason }),
        ...(change.status === undefined ? {} : { status: change.status }),
        ...(change.settled_at === undefined ? {} : { settled_at: change.settled_at }),
        updated_at: change.now,
      },
    });
    return rowOf(row);
  }
}
