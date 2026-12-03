import { randomUUID } from 'node:crypto';

import { EmployeeReceivableStatus, PayrollRunStatus, ReceivableKind } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { Prisma } from '../../src/generated/prisma/client.js';

// add-receivables task 2.3 — receivables typed by the tests, never seeded; and the payroll rows a
// receivable's balance reads: a run in any status, the employee's entry, one ADVANCE / LOAN line and an
// optional repayment row (design D3, the way finish-payroll.int.test.ts writes a run).

const { users } = FIXTURE_IDS;
const ISSUED_BY = users.E001;

export interface ReceivableSeed {
  readonly employee_id: string;
  readonly kind?: number;
  readonly principal_amount: number;
  readonly installment_amount?: number | null;
  readonly issued_at?: string;
  readonly status?: number;
  readonly reason?: string | null;
  readonly cash_out_id?: string | null;
}

/** One receivable row written directly; `issued_at` is a Myanmar local time (`2026-10-05T09:30:00`). */
export async function buildReceivable(
  prisma: PrismaService,
  seed: ReceivableSeed,
): Promise<string> {
  const id = randomUUID();
  const status = seed.status ?? EmployeeReceivableStatus.ACTIVE;
  const issued = new Date(`${seed.issued_at ?? '2026-10-05T09:30:00'}+06:30`);
  await prisma.employee_receivables.create({
    data: {
      id,
      employee_id: seed.employee_id,
      kind: seed.kind ?? ReceivableKind.SALARY_ADVANCE,
      principal_amount: BigInt(seed.principal_amount),
      installment_amount:
        seed.installment_amount === undefined || seed.installment_amount === null
          ? null
          : BigInt(seed.installment_amount),
      issued_at: issued,
      issued_by_user_id: ISSUED_BY,
      status,
      settled_at: status === EmployeeReceivableStatus.SETTLED ? issued : null,
      reason: seed.reason ?? 'Test',
      cash_out_id: seed.cash_out_id ?? null,
      created_at: issued,
      updated_at: issued,
    },
  });
  return id;
}

export interface PayrollSeed {
  readonly receivable_id: string;
  readonly employee_id: string;
  readonly run_status: (typeof PayrollRunStatus)[keyof typeof PayrollRunStatus];
  readonly line_amount: number;
  /** A repayment row for the line (what Mark paid writes). */
  readonly repaid?: boolean;
  readonly period_start?: string;
  readonly period_end?: string;
}

/** The ADVANCE / LOAN category of the company, made once (system codes 7 / 8 — DB Part 5). */
async function category(prisma: PrismaService, companyId: string, loan: boolean): Promise<string> {
  const code = loan ? 8 : 7;
  const found = await prisma.payroll_line_categories.findFirst({
    where: { company_id: companyId, system_code: code },
  });
  if (found !== null) return found.id;
  const id = randomUUID();
  await prisma.payroll_line_categories.create({
    data: {
      id,
      company_id: companyId,
      name_mm: loan ? 'Loan repayment' : 'Advance repayment',
      kind: 2,
      system_code: code,
    },
  });
  return id;
}

/** The fields payroll_runs_status_fields_chk and payroll_runs_reopen_chk ask for each run status. */
export function runFields(
  status: PayrollSeed['run_status'],
  at: Date,
): Partial<Prisma.payroll_runsUncheckedCreateInput> {
  const by = ISSUED_BY;
  const calculated = { calculated_at: at, calculated_by_user_id: by, rules_snapshot: {} };
  const finalized = { finalized_at: at, finalized_by_user_id: by };
  const published = { published_at: at, published_by_user_id: by };
  const paid = { paid_at: at, paid_by_user_id: by };
  if (status === PayrollRunStatus.DRAFT) {
    // A draft that already has lines was reopened (a first draft has no entries).
    return {
      status,
      reopen_count: 1,
      last_reopened_at: at,
      last_reopened_by_user_id: by,
      last_reopen_reason: 'Reopened for a correction',
    };
  }
  if (status === PayrollRunStatus.CALCULATED) return { status, ...calculated };
  if (status === PayrollRunStatus.FINALIZED) return { status, ...calculated, ...finalized };
  if (status === PayrollRunStatus.PUBLISHED) {
    return { status, ...calculated, ...finalized, ...published };
  }
  return { status, ...calculated, ...finalized, ...published, ...paid };
}

/** A run, the entry of the employee and one ADVANCE / LOAN line of the receivable. */
export async function buildReceivablePayroll(
  prisma: PrismaService,
  seed: PayrollSeed,
): Promise<{ run_id: string; line_id: string }> {
  const company = await prisma.companies.findFirstOrThrow();
  const receivable = await prisma.employee_receivables.findUniqueOrThrow({
    where: { id: seed.receivable_id },
  });
  const at = new Date('2026-10-01T09:00:00+06:30');
  // Runs of one company may not overlap (payroll_runs_no_overlap): each call takes the next month
  // before September 2026 (the first call keeps 01 – 30 Sep) unless the seed names a period.
  const earlier = await prisma.payroll_runs.count();
  const monthStart = new Date(Date.UTC(2026, 8 - earlier, 1));
  const monthEnd = new Date(Date.UTC(2026, 9 - earlier, 0));
  const runId = randomUUID();
  const entryId = randomUUID();
  const lineId = randomUUID();
  await prisma.payroll_runs.create({
    data: {
      id: runId,
      company_id: company.id,
      period_start:
        seed.period_start === undefined ? monthStart : new Date(`${seed.period_start}T00:00:00Z`),
      period_end:
        seed.period_end === undefined ? monthEnd : new Date(`${seed.period_end}T00:00:00Z`),
      ...runFields(seed.run_status, at),
      created_by_user_id: ISSUED_BY,
    },
  });
  await prisma.payroll_entries.create({
    data: { id: entryId, payroll_run_id: runId, employee_id: seed.employee_id },
  });
  await prisma.payroll_lines.create({
    data: {
      id: lineId,
      payroll_entry_id: entryId,
      category_id: await category(
        prisma,
        company.id,
        receivable.kind === ReceivableKind.STAFF_LOAN,
      ),
      kind: 2,
      source: 1,
      description_mm: 'Receivable',
      amount: BigInt(seed.line_amount),
      auto_amount: BigInt(seed.line_amount),
      employee_receivable_id: seed.receivable_id,
    },
  });
  if (seed.repaid === true) {
    await prisma.employee_receivable_repayments.create({
      data: {
        id: randomUUID(),
        employee_receivable_id: seed.receivable_id,
        amount: BigInt(seed.line_amount),
        payroll_line_id: lineId,
      },
    });
  }
  return { run_id: runId, line_id: lineId };
}

/** A cash repayment row (owner C3): received by U Kyaw Zin at `received_at`. */
export async function buildCashRepayment(
  prisma: PrismaService,
  receivableId: string,
  amount: number,
  receivedAt = '2026-10-05T09:00:00',
): Promise<string> {
  const id = randomUUID();
  await prisma.employee_receivable_repayments.create({
    data: {
      id,
      employee_receivable_id: receivableId,
      amount: BigInt(amount),
      received_at: new Date(`${receivedAt}+06:30`),
      received_by_user_id: ISSUED_BY,
      note: 'Cash',
    },
  });
  return id;
}

/** The type 2 cash out (EMPLOYEE_BALANCE) a drawer-issued receivable points to — its reason made once. */
export async function buildCashOut(
  prisma: PrismaService,
  employeeId: string,
  amount: number,
): Promise<string> {
  const employee = await prisma.employees.findUniqueOrThrow({ where: { id: employeeId } });
  const reason =
    (await prisma.cash_out_reasons.findFirst({
      where: { company_id: employee.company_id, accounting_type: 2 },
    })) ??
    (await prisma.cash_out_reasons.create({
      data: {
        id: randomUUID(),
        company_id: employee.company_id,
        name_mm: 'Staff advance',
        accounting_type: 2,
        receivable_kind: ReceivableKind.SALARY_ADVANCE,
      },
    }));
  const id = randomUUID();
  const at = new Date('2026-10-05T09:30:00+06:30');
  await prisma.cash_outs.create({
    data: {
      id,
      client_request_id: randomUUID(),
      branch_id: FIXTURE_IDS.branches.B3,
      reason_id: reason.id,
      accounting_type: 2,
      amount: BigInt(amount),
      employee_id: employeeId,
      occurred_at: at,
      business_date: new Date('2026-10-05T00:00:00Z'),
      recorded_by_user_id: ISSUED_BY,
    },
  });
  return id;
}
