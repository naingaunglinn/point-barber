import { randomUUID } from 'node:crypto';

import { PayrollLineKind, PayrollLineSource, PayrollSystemCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { buildSaleLine } from './commission.js';

// add-payroll-runs A2b — the derived rows of a run that a cancel deletes: one entry with a BASIC and a
// COMMISSION line, one attendance item (LATE_TO_ABSENT needs no reference — payroll_attendance_items_refs_chk)
// and, when an assignment is given, a commission result with one line. Runs themselves come from
// `buildFinalizedRun` (builders/commission.ts), which fills the status-dependent columns.

const { employees, branches } = FIXTURE_IDS;

async function systemCategory(prisma: PrismaService, code: number, name: string): Promise<string> {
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
      name_mm: name,
      name_en: name,
      kind: PayrollLineKind.EARNING,
      system_code: code,
      sort_order: code,
    },
  });
  return id;
}

export interface EntryRows {
  readonly entry_id: string;
  readonly commission_result_id: string | null;
}

export async function buildEntryRows(
  prisma: PrismaService,
  spec: {
    readonly run: string;
    readonly employee: keyof typeof employees;
    readonly basic: number;
    readonly commission: number;
    readonly assignment?: string;
  },
): Promise<EntryRows> {
  const entryId = randomUUID();
  const gross = spec.basic + spec.commission;
  await prisma.payroll_entries.create({
    data: {
      id: entryId,
      payroll_run_id: spec.run,
      employee_id: employees[spec.employee],
      basic_salary_amount: BigInt(spec.basic),
      gross_amount: BigInt(gross),
      net_amount: BigInt(gross),
    },
  });
  const basicCategory = await systemCategory(prisma, PayrollSystemCode.BASIC, 'Basic');
  const commissionCategory = await systemCategory(
    prisma,
    PayrollSystemCode.COMMISSION,
    'Commission',
  );
  let resultId: string | null = null;
  if (spec.assignment !== undefined) {
    resultId = randomUUID();
    await prisma.commission_results.create({
      data: {
        id: resultId,
        payroll_run_id: spec.run,
        employee_id: employees[spec.employee],
        employee_commission_plan_id: spec.assignment,
        commissionable_amount: BigInt(spec.commission * 10),
        commission_amount: BigInt(spec.commission),
      },
    });
    // An EARN line points at a sale line (commission_result_lines_kind_refs_chk).
    const sale = await buildSaleLine(prisma, {
      branch: branches.B3,
      employee: spec.employee,
      amount: spec.commission * 10,
    });
    await prisma.commission_result_lines.create({
      data: {
        id: randomUUID(),
        commission_result_id: resultId,
        kind: 1,
        sale_item_id: sale.itemId,
        branch_id: branches.B3,
        base_amount: BigInt(spec.commission * 10),
        rate_percent: 10,
        commission_amount: BigInt(spec.commission),
      },
    });
  }
  const line = (category: string, amount: number, order: number, result: string | null) => ({
    id: randomUUID(),
    payroll_entry_id: entryId,
    category_id: category,
    kind: PayrollLineKind.EARNING,
    source: PayrollLineSource.AUTO,
    description_mm: 'Line',
    amount: BigInt(amount),
    auto_amount: BigInt(amount),
    commission_result_id: result,
    sort_order: order,
  });
  await prisma.payroll_lines.createMany({
    data: [
      line(basicCategory, spec.basic, 10, null),
      line(commissionCategory, spec.commission, 20, resultId),
    ],
  });
  await prisma.payroll_attendance_items.create({
    data: {
      id: randomUUID(),
      payroll_entry_id: entryId,
      item_date: new Date('2026-09-10T00:00:00Z'),
      item_type: 5,
      day_portion: 1,
      auto_deduction_amount: 0n,
      deduction_amount: 0n,
    },
  });
  return { entry_id: entryId, commission_result_id: resultId };
}
