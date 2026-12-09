import { randomUUID } from 'node:crypto';

import { AllocationBasis, PayrollSystemCode, ReceivableKind } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { POINT_TIERS, buildAssignment, buildCommissionPlan, buildSaleLine } from './commission.js';
import { buildEarnLine, buildPayrollRun, buildRefundItem } from './payroll-calc.js';
import { buildCashRepayment, buildReceivable } from './receivables.js';
import { buildSalary } from './salaries.js';

// add-reports-operations task 1.7 (⑦ part · design "Scenario rows") — Ko Aung (E004) and Ko Min (E005) on the sales
// rows of `report-scenario.ts`: the plans and salaries, RUN-SEP (FINALIZED, 100 % B3), the loan R1 with its
// 20,000 instalment line, R2 of 03/Oct, and RF-SEP — the 02/Oct refund of Ko Aung's 21/Sep Haircut 10,000 that
// a run of October would book as a REVERSAL of −1,500. The amounts are typed here and never seeded.

const { employees, branches } = FIXTURE_IDS;
const day = (value: string): Date => new Date(`${value}T00:00:00Z`);

export interface PayrollScenario {
  readonly runSep: string;
  readonly entries: { readonly aung: string; readonly min: string };
  readonly r1: string;
  readonly r2: string;
}

async function category(prisma: PrismaService, code: number): Promise<string> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const found = await prisma.payroll_line_categories.findFirst({
    where: { company_id: company.id, system_code: code },
    select: { id: true },
  });
  if (found !== null) return found.id;
  const id = randomUUID();
  await prisma.payroll_line_categories.create({
    data: {
      id,
      company_id: company.id,
      name_mm: `Category ${code}`,
      kind: code === PayrollSystemCode.ADVANCE_REPAYMENT ? 2 : 1,
      system_code: code,
    },
  });
  return id;
}

/** An entry of `run` with its 100 % allocation to B3 (D-PAYR-08); the net is gross − deduction. */
export async function buildEntry(
  prisma: PrismaService,
  spec: {
    readonly run: string;
    readonly employee: keyof typeof employees;
    readonly basic: number;
    readonly gross: number;
    readonly deduction?: number;
    readonly allocations?: readonly { readonly branch: string; readonly gross: number }[];
  },
): Promise<string> {
  const id = randomUUID();
  const deduction = spec.deduction ?? 0;
  await prisma.payroll_entries.create({
    data: {
      id,
      payroll_run_id: spec.run,
      employee_id: employees[spec.employee],
      basic_salary_amount: BigInt(spec.basic),
      gross_amount: BigInt(spec.gross),
      deduction_amount: BigInt(deduction),
      net_amount: BigInt(spec.gross - deduction),
    },
  });
  const parts = spec.allocations ?? [{ branch: branches.B3, gross: spec.gross }];
  await prisma.payroll_entry_branch_allocations.createMany({
    data: parts.map((part) => ({
      id: randomUUID(),
      payroll_entry_id: id,
      branch_id: part.branch,
      ratio: part.gross === spec.gross ? 1 : part.gross / spec.gross,
      allocated_gross_amount: BigInt(part.gross),
      basis: AllocationBasis.ATTENDANCE_HOURS,
    })),
  });
  return id;
}

/** The ⑦ rows of September: RUN-SEP, R1, R2 and RF-SEP, with the plans of both barbers. */
export async function seedPayrollScenario(prisma: PrismaService): Promise<PayrollScenario> {
  const { planId } = await buildCommissionPlan(prisma, { tiers: POINT_TIERS });
  const aungPlan = await buildAssignment(prisma, {
    employee: 'E004',
    plan: planId,
    from: '2026-09-01',
  });
  await buildAssignment(prisma, { employee: 'E005', plan: planId, from: '2026-10-01' });
  await buildSalary(prisma, { employee: 'E004', amount: 300_000, from: '2026-09-01' });
  await buildSalary(prisma, { employee: 'E005', amount: 250_000, from: '2026-09-01' });

  const runSep = await buildPayrollRun(prisma, {
    start: '2026-09-01',
    end: '2026-09-30',
    status: 3,
    calculatedAt: new Date('2026-10-01T08:30:00+06:30'),
  });
  const aung = await buildEntry(prisma, {
    run: runSep,
    employee: 'E004',
    basic: 300_000,
    gross: 360_000,
    deduction: 20_000,
  });
  const min = await buildEntry(prisma, {
    run: runSep,
    employee: 'E005',
    basic: 250_000,
    gross: 250_000,
  });

  // Ko Aung's EARN lines: the 21/Sep Haircut of RF-SEP (10,000 → 1,500) and the rest at B3 (390,000 → 58,500).
  const haircut = await buildSaleLine(prisma, {
    branch: branches.B3,
    employee: 'E004',
    amount: 10_000,
    finishedAt: new Date('2026-09-21T12:00:00+06:30'),
  });
  const rest = await buildSaleLine(prisma, {
    branch: branches.B3,
    employee: 'E004',
    amount: 390_000,
    finishedAt: new Date('2026-09-22T12:00:00+06:30'),
  });
  const earn = {
    run: runSep,
    employee: 'E004',
    assignment: aungPlan,
    branch: branches.B3,
  } as const;
  await buildEarnLine(prisma, {
    ...earn,
    saleItem: haircut.itemId,
    base: 10_000,
    commission: 1_500,
  });
  await buildEarnLine(prisma, {
    ...earn,
    saleItem: rest.itemId,
    base: 390_000,
    commission: 58_500,
  });
  const tier = (
    order: number,
    from: number,
    to: number | null,
    base: number,
    commission: number,
  ) => ({
    tier_order: order,
    from_amount: from,
    to_amount: to,
    rate_percent: order === 1 ? 15 : 20,
    base_amount: base,
    commission_amount: commission,
  });
  await prisma.commission_results.updateMany({
    where: { payroll_run_id: runSep },
    data: {
      effective_rate_percent: 15,
      tier_breakdown: [tier(1, 0, 2_250_000, 400_000, 60_000), tier(2, 2_250_000, null, 0, 0)],
    },
  });

  // R1: Ko Aung's 50,000 advance of 10/Sep with RUN-SEP's 20,000 instalment (a payroll line of the run).
  const r1 = await buildReceivable(prisma, {
    employee_id: employees.E004,
    kind: ReceivableKind.SALARY_ADVANCE,
    principal_amount: 50_000,
    installment_amount: 20_000,
    issued_at: '2026-09-10T09:00:00',
  });
  await prisma.payroll_lines.create({
    data: {
      id: randomUUID(),
      payroll_entry_id: aung,
      category_id: await category(prisma, PayrollSystemCode.ADVANCE_REPAYMENT),
      kind: 2,
      source: 1,
      description_mm: 'Advance repayment',
      amount: 20_000n,
      auto_amount: 20_000n,
      employee_receivable_id: r1,
    },
  });
  const r2 = await buildReceivable(prisma, {
    employee_id: employees.E004,
    kind: ReceivableKind.SALARY_ADVANCE,
    principal_amount: 20_000,
    issued_at: '2026-10-03T10:00:00',
  });

  // RF-SEP: 02/Oct 2:00 PM, after RUN-SEP's `calculated_at`.
  await buildRefundItem(prisma, {
    saleId: haircut.saleId,
    itemId: haircut.itemId,
    branch: branches.B3,
    amount: 10_000,
    at: new Date('2026-10-02T14:00:00+06:30'),
  });
  return { runSep, entries: { aung, min }, r1, r2 };
}

/** A cash repayment of R2 on 06/Oct — after the report's end date, so a balance at 05/Oct never subtracts it. */
export const lateCashRepayment = (prisma: PrismaService, receivableId: string) =>
  buildCashRepayment(prisma, receivableId, 5_000, '2026-10-06T09:00:00');
