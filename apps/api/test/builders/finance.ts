import { randomUUID } from 'node:crypto';

import {
  ExpensePaidVia,
  ExpenseSource,
  ExpenseStatus,
  ManualIncomeStatus,
  ScopeType,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { assignRole, type Assignment } from '../helpers/roles.js';

// add-expenses-incomes task 1.9 (design D12 · brief "Fixture additions") — the Part 7 rows and test roles
// that the integration tests of the ledgers need, inserted directly so each meets the DB Part 7 checks
// (`expenses_source_refs_chk`, `expenses_status_fields_chk`, `expenses_deleted_chk`, the income twins and
// `daily_closings_status_fields_chk`). A row that breaks a check is refused by the database, not by the
// builder. Test data only. `buildClosedDay` is the one name that add-cash-outs-returns task 1.8 uses too.

const { users, branches } = FIXTURE_IDS;
const ADMIN = users.E001;
const NOON = new Date('2026-10-05T11:05:00+06:30');

/** The MMT `date` column of a business date `YYYY-MM-DD`. */
const dateColumn = (date: string): Date => new Date(`${date}T00:00:00Z`);

const company = async (prisma: PrismaService): Promise<string> =>
  (await prisma.companies.findFirstOrThrow({ select: { id: true } })).id;

/** An expense category of the company, made once per name (`system_code` only when given). */
export async function expenseCategory(
  prisma: PrismaService,
  spec: { readonly name?: string; readonly systemCode?: number } = {},
): Promise<string> {
  const companyId = await company(prisma);
  const name = spec.name ?? 'Electricity';
  const found = await prisma.expense_categories.findFirst({
    where: { company_id: companyId, name_mm: name, archived_at: null },
    select: { id: true },
  });
  if (found !== null) return found.id;
  const id = randomUUID();
  await prisma.expense_categories.create({
    data: {
      id,
      company_id: companyId,
      name_mm: name,
      name_en: name,
      system_code: spec.systemCode ?? null,
    },
  });
  return id;
}

/** An income category of the company, made once per name. */
export async function incomeCategory(
  prisma: PrismaService,
  name = 'Other income',
): Promise<string> {
  const companyId = await company(prisma);
  const found = await prisma.income_categories.findFirst({
    where: { company_id: companyId, name_mm: name, archived_at: null },
    select: { id: true },
  });
  if (found !== null) return found.id;
  const id = randomUUID();
  await prisma.income_categories.create({
    data: { id, company_id: companyId, name_mm: name, name_en: name },
  });
  return id;
}

export interface ExpenseSpec {
  /** Default 1 MANUAL. Sources 2 – 6 need their reference below (the CHECK says which). */
  readonly source?: ExpenseSource;
  /** Default 2 APPROVED; 1 PENDING and 3 REJECTED are for source 1 only (the CHECK). */
  readonly status?: (typeof ExpenseStatus)[keyof typeof ExpenseStatus];
  /** Default B3; `null` = company-wide. */
  readonly branch?: string | null;
  readonly category?: string;
  /** Default 150,000. A source 6 row is negative. */
  readonly amount?: bigint;
  /** `YYYY-MM-DD`, default 2026-10-05. */
  readonly date?: string;
  readonly description?: string | null;
  /** Default Bank for source 1, null for the automatic sources. */
  readonly paidVia?: ExpensePaidVia | null;
  /** Default Ma Hnin (E002). */
  readonly requestedBy?: string;
  /** The decider of an APPROVED / REJECTED row; default U Kyaw Zin (E001). */
  readonly decidedBy?: string;
  readonly decidedAt?: Date;
  readonly rejectionReason?: string;
  readonly deleted?: { readonly by?: string; readonly reason?: string; readonly at?: Date };
  readonly cashOutId?: string;
  readonly payrollAllocationId?: string;
  readonly purchaseId?: string;
  readonly originalExpenseId?: string;
  readonly cashReturnId?: string;
  readonly clientRequestId?: string;
  readonly createdAt?: Date;
}

/** One `expenses` row of any source, status, branch, category and date; returns its id. */
export async function buildExpense(prisma: PrismaService, spec: ExpenseSpec = {}): Promise<string> {
  const source = spec.source ?? ExpenseSource.MANUAL;
  const status = spec.status ?? ExpenseStatus.APPROVED;
  const decided = status !== ExpenseStatus.PENDING;
  const decidedAt = spec.decidedAt ?? NOON;
  const id = randomUUID();
  await prisma.expenses.create({
    data: {
      id,
      client_request_id:
        spec.clientRequestId ?? (source === ExpenseSource.MANUAL ? randomUUID() : null),
      company_id: await company(prisma),
      branch_id: spec.branch === undefined ? branches.B3 : spec.branch,
      category_id: spec.category ?? (await expenseCategory(prisma)),
      source,
      amount: spec.amount ?? (source === ExpenseSource.CASH_RETURN_REVERSAL ? -150_000n : 150_000n),
      expense_date: dateColumn(spec.date ?? '2026-10-05'),
      description_mm: spec.description ?? null,
      paid_via:
        spec.paidVia === undefined
          ? source === ExpenseSource.MANUAL
            ? ExpensePaidVia.BANK
            : null
          : spec.paidVia,
      status,
      requested_by_user_id: spec.requestedBy ?? users.E002,
      approved_by_user_id: decided ? (spec.decidedBy ?? ADMIN) : null,
      approved_at: decided ? decidedAt : null,
      rejection_reason:
        status === ExpenseStatus.REJECTED ? (spec.rejectionReason ?? 'Receipt missing') : null,
      ...(spec.deleted === undefined
        ? {}
        : {
            deleted_at: spec.deleted.at ?? NOON,
            deleted_by_user_id: spec.deleted.by ?? ADMIN,
            deletion_reason: spec.deleted.reason ?? 'Entered twice',
          }),
      cash_out_id: spec.cashOutId ?? null,
      payroll_entry_branch_allocation_id: spec.payrollAllocationId ?? null,
      purchase_id: spec.purchaseId ?? null,
      original_expense_id: spec.originalExpenseId ?? null,
      cash_return_id: spec.cashReturnId ?? null,
      created_at: spec.createdAt ?? NOON,
      updated_at: spec.createdAt ?? NOON,
    },
  });
  return id;
}

export interface ManualIncomeSpec {
  /** Default 1 PENDING. */
  readonly status?: (typeof ManualIncomeStatus)[keyof typeof ManualIncomeStatus];
  /** Default B3; `null` = company-wide. */
  readonly branch?: string | null;
  readonly category?: string;
  /** Default 20,000. */
  readonly amount?: bigint;
  /** `YYYY-MM-DD`, default 2026-10-05. */
  readonly date?: string;
  /** Default the base-seed CASH method. */
  readonly paymentMethod?: string;
  readonly description?: string | null;
  readonly requestedBy?: string;
  readonly decidedBy?: string;
  readonly decidedAt?: Date;
  readonly rejectionReason?: string;
  readonly deleted?: { readonly by?: string; readonly reason?: string; readonly at?: Date };
  readonly clientRequestId?: string;
  readonly createdAt?: Date;
}

/** The id of a payment method by its seed code. */
export async function methodId(prisma: PrismaService, code: 'CASH' | 'KBZPAY'): Promise<string> {
  const row = await prisma.payment_methods.findFirstOrThrow({
    where: { code },
    select: { id: true },
  });
  return row.id;
}

/** One `manual_incomes` row; returns its id. */
export async function buildManualIncome(
  prisma: PrismaService,
  spec: ManualIncomeSpec = {},
): Promise<string> {
  const status = spec.status ?? ManualIncomeStatus.PENDING;
  const decided = status !== ManualIncomeStatus.PENDING;
  const id = randomUUID();
  await prisma.manual_incomes.create({
    data: {
      id,
      client_request_id: spec.clientRequestId ?? randomUUID(),
      company_id: await company(prisma),
      branch_id: spec.branch === undefined ? branches.B3 : spec.branch,
      category_id: spec.category ?? (await incomeCategory(prisma)),
      amount: spec.amount ?? 20_000n,
      income_date: dateColumn(spec.date ?? '2026-10-05'),
      payment_method_id: spec.paymentMethod ?? (await methodId(prisma, 'CASH')),
      description_mm: spec.description ?? null,
      status,
      requested_by_user_id: spec.requestedBy ?? users.E002,
      approved_by_user_id: decided ? (spec.decidedBy ?? ADMIN) : null,
      approved_at: decided ? (spec.decidedAt ?? NOON) : null,
      rejection_reason:
        status === ManualIncomeStatus.REJECTED ? (spec.rejectionReason ?? 'Receipt missing') : null,
      ...(spec.deleted === undefined
        ? {}
        : {
            deleted_at: spec.deleted.at ?? NOON,
            deleted_by_user_id: spec.deleted.by ?? ADMIN,
            deletion_reason: spec.deleted.reason ?? 'Entered twice',
          }),
      created_at: spec.createdAt ?? NOON,
      updated_at: spec.createdAt ?? NOON,
    },
  });
  return id;
}

/**
 * A CLOSED `daily_closings` row with `closed_by` and `closed_at` (B3 on 04/Oct, closed by Ma Hnin at 9:05 PM
 * by default — the fixture of the day-lock scenarios). All figures 0 and counted = expected, so the row
 * meets `daily_closings_expected_chk` and `daily_closings_status_fields_chk`.
 */
export async function buildClosedDay(
  prisma: PrismaService,
  spec: {
    readonly branch?: string;
    readonly date?: string;
    readonly closedBy?: string;
    readonly closedAt?: Date;
  } = {},
): Promise<string> {
  const id = randomUUID();
  const date = spec.date ?? '2026-10-04';
  await prisma.daily_closings.create({
    data: {
      id,
      branch_id: spec.branch ?? branches.B3,
      business_date: dateColumn(date),
      status: 2,
      counted_cash_amount: 0n,
      closed_by_user_id: spec.closedBy ?? users.E002,
      closed_at: spec.closedAt ?? new Date(`${date}T21:05:00+06:30`),
    },
  });
  return id;
}

// The test roles of the brief ("Fixture additions"): integration tests only, never in a seed.
const EXPENSE = ['view', 'create', 'update', 'delete', 'approve'].map((a) => `expense.${a}`);
const INCOME = ['view', 'create', 'update', 'delete', 'approve'].map((a) => `income.${a}`);

/** "Expense approver": view and approve of both ledgers at B3 — Ma Hnin, Ko Min. */
export const expenseApprover = (prisma: PrismaService, employeeId: string): Promise<Assignment> =>
  assignRole(prisma, {
    name: 'Expense approver',
    employeeId,
    codes: ['expense.view', 'expense.approve', 'income.view', 'income.approve'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B3],
  });

/** "Expense clerk": create of both ledgers at B3 — Ko Aung, Ko Min. */
export const expenseClerk = (prisma: PrismaService, employeeId: string): Promise<Assignment> =>
  assignRole(prisma, {
    name: 'Expense clerk',
    employeeId,
    codes: ['expense.create', 'income.create'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B3],
  });

/** "Expense desk": the ten codes at company scope, no `payroll.view`. */
export const expenseDesk = (prisma: PrismaService, employeeId: string): Promise<Assignment> =>
  assignRole(prisma, {
    name: 'Expense desk',
    employeeId,
    codes: [...EXPENSE, ...INCOME],
    scope: ScopeType.COMPANY,
  });

/** "Expense deleter": `expense.delete` at B3. */
export const expenseDeleter = (prisma: PrismaService, employeeId: string): Promise<Assignment> =>
  assignRole(prisma, {
    name: 'Expense deleter',
    employeeId,
    codes: ['expense.delete'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B3],
  });

/**
 * "Pay desk": `expense.create` and `payroll.view` at company scope, no approve. `payroll.view` is defined by
 * add-receivables A1 (on `main`), so the catalogue sync provides it.
 */
export const payDesk = (prisma: PrismaService, employeeId: string): Promise<Assignment> =>
  assignRole(prisma, {
    name: 'Pay desk',
    employeeId,
    codes: ['expense.create', 'payroll.view'],
    scope: ScopeType.COMPANY,
  });
