import { randomUUID } from 'node:crypto';

import {
  type BusinessDate,
  ExpenseSource,
  type Mmk,
  PayrollRunStatus,
  type RefundKind,
  monthBounds,
  plusDays,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { Tx } from '../../src/common/database/transaction-runner.js';
import { type Row, reportSale, type BuiltSale } from './report-scenario.js';
import { buildClosedDay } from './cash-closing.js';
import { buildExpense } from './finance.js';
import { insertRefund } from './refunds.js';
import { runFields } from './receivables.js';

// add-pnl task 1.10 (design D10 · CG-TEST-04 · CG-TEST-08 · brief "Fixture additions") — the P&L's own builders,
// each a thin layer over an existing writer so every row meets the DB checks (`sales_amounts_chk`, the line CHECKs,
// `refunds`, `payroll_runs_status_fields_chk`, `daily_closings_status_fields_chk`, `expenses_source_refs_chk`). They
// take a `Tx` as well as the PrismaService, so a scenario may write its rows inside a transaction it rolls back and
// leave the base story untouched. Test data only, never seeded.

const { employees, users } = FIXTURE_IDS;
const MIN = 60_000;

export interface FinishedSaleSpec {
  readonly branch: string;
  /** `B3-2026-SEP-00001` — the year, month and sequence columns are read from it. */
  readonly receipt: string;
  /** The instant the sale is finished at; `business_date` is its Myanmar date (`sales_business_date_chk`). */
  readonly at: Date;
  /** SERVICE lines name their performer (`by`); a TRANSPORT_FEE line has no performer and no discount. */
  readonly lines: Row['lines'];
  readonly serviceCharge?: number;
  readonly tax?: number;
  readonly discountCodeId?: string;
  /** Payments of the sale; none by default (revenue does not read them). */
  readonly payments?: Row['payments'];
  /** `false` writes a sale with no visit (a product-only sale, or a sale finished across midnight). */
  readonly visit?: boolean;
  /** An OPEN sale (status 1) or a CANCELLED one (status 0) instead of a FINISHED one. */
  readonly state?: 'open' | 'cancelled';
}

/** A sale with its lines: FINISHED unless `state` says otherwise. */
export function buildFinishedSale(db: Tx, spec: FinishedSaleSpec): Promise<BuiltSale> {
  const performer = spec.lines.find((line) => line.by !== undefined)?.by;
  const row: Row = {
    receipt: spec.receipt,
    branch: spec.branch,
    at: spec.at,
    lines: spec.lines,
    payments: spec.payments ?? [],
    customer: null,
    ...(spec.discountCodeId === undefined ? {} : { discountCodeId: spec.discountCodeId }),
    ...(spec.serviceCharge === undefined ? {} : { serviceCharge: spec.serviceCharge }),
    ...(spec.tax === undefined ? {} : { tax: spec.tax }),
    ...(spec.state === 'open' ? { open: true } : {}),
    ...(spec.state === 'cancelled' ? { cancelled: true } : {}),
    ...(performer === undefined || spec.visit === false || spec.state !== undefined
      ? {}
      : { visit: { performer, startedAt: new Date(spec.at.getTime() - 20 * MIN) } }),
  };
  return reportSale(db, row);
}

export interface RefundBuild {
  readonly saleId: string;
  readonly branch: string;
  readonly kind: RefundKind;
  readonly amount: Mmk;
  readonly receipt: string;
  /** The refund's own business date (12:00 MMT of it) unless `at` says the instant (midnight scenarios). */
  readonly businessDate?: BusinessDate;
  readonly at?: Date;
  readonly method?: 'CASH' | 'KBZPAY';
  readonly items?: readonly { saleItemId: string; quantity: number; amount: Mmk }[];
}

/** A refund of kind 1 or 2 on a business date; its `business_date` is the MMT date of `refunded_at`. */
export function buildRefund(db: Tx, spec: RefundBuild): Promise<string> {
  const at =
    spec.at ??
    (spec.businessDate === undefined ? undefined : new Date(`${spec.businessDate}T12:00:00+06:30`));
  return insertRefund(db, {
    saleId: spec.saleId,
    branch: spec.branch,
    kind: spec.kind,
    amount: spec.amount,
    receipt: spec.receipt,
    ...(at === undefined ? {} : { at }),
    ...(spec.method === undefined ? {} : { method: spec.method }),
    ...(spec.items === undefined ? {} : { items: spec.items }),
  });
}

export interface SalaryRow {
  readonly branch: string;
  readonly amount: bigint;
  /** A distinct employee per row of one run (`payroll_entries` is one per employee). */
  readonly employee: keyof typeof employees;
}

export interface PayrollRunBuild {
  readonly status: (typeof PayrollRunStatus)[keyof typeof PayrollRunStatus];
  readonly start: BusinessDate;
  readonly end: BusinessDate;
  /** Source 3 rows dated the run's period end, each with its entry and branch allocation. */
  readonly salaries?: readonly SalaryRow[];
}

async function categoryByEnglishName(db: Tx, name: string): Promise<string> {
  return (
    await db.expense_categories.findFirstOrThrow({
      where: { name_en: name, archived_at: null },
      select: { id: true },
    })
  ).id;
}

/** A payroll run in any status; the periods of one company may not overlap (`payroll_runs_no_overlap`). */
export async function buildPayrollRun(
  db: Tx,
  spec: PayrollRunBuild,
): Promise<{ runId: string; expenseIds: string[] }> {
  const company = await db.companies.findFirstOrThrow({ select: { id: true } });
  const runId = randomUUID();
  await db.payroll_runs.create({
    data: {
      id: runId,
      company_id: company.id,
      period_start: new Date(`${spec.start}T00:00:00Z`),
      period_end: new Date(`${spec.end}T00:00:00Z`),
      ...runFields(spec.status, new Date(`${spec.end}T21:00:00+06:30`)),
      created_by_user_id: users.E001,
    },
  });
  const expenseIds: string[] = [];
  for (const salary of spec.salaries ?? []) {
    const entryId = randomUUID();
    const allocationId = randomUUID();
    await db.payroll_entries.create({
      data: { id: entryId, payroll_run_id: runId, employee_id: employees[salary.employee] },
    });
    await db.payroll_entry_branch_allocations.create({
      data: {
        id: allocationId,
        payroll_entry_id: entryId,
        branch_id: salary.branch,
        ratio: 1,
        allocated_gross_amount: salary.amount,
        basis: 1,
      },
    });
    expenseIds.push(
      await buildExpense(db, {
        source: ExpenseSource.PAYROLL,
        amount: salary.amount,
        date: spec.end,
        branch: salary.branch,
        category: await categoryByEnglishName(db, 'Salary'),
        payrollAllocationId: allocationId,
      }),
    );
  }
  return { runId, expenseIds };
}

/** Every day of the branch's month CLOSED, up to `through` when given (the story's B3 closes 01/Oct – 04/Oct). */
export async function buildClosedMonth(
  db: Tx,
  spec: { readonly branch: string; readonly month: string; readonly through?: BusinessDate },
): Promise<number> {
  const { first, last } = monthBounds(`${spec.month}-01`);
  const end = spec.through ?? last;
  let count = 0;
  for (let day = first; day <= end; day = plusDays(day, 1)) {
    await buildClosedDay(db, spec.branch, day);
    count += 1;
  }
  return count;
}

/** A cash return of a cash out (a part or the whole), into any branch's drawer. */
export async function buildCashReturn(
  db: Tx,
  spec: {
    readonly cashOutId: string;
    readonly branch: string;
    readonly amount: bigint;
    readonly date: BusinessDate;
  },
): Promise<string> {
  const id = randomUUID();
  await db.cash_returns.create({
    data: {
      id,
      client_request_id: randomUUID(),
      cash_out_id: spec.cashOutId,
      branch_id: spec.branch,
      amount: spec.amount,
      returned_at: new Date(`${spec.date}T10:00:00+06:30`),
      business_date: new Date(`${spec.date}T00:00:00Z`),
      received_by_user_id: users.E001,
    },
  });
  return id;
}
