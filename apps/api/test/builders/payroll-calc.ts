import { randomUUID } from 'node:crypto';

import { type Mmk, RefundKind, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { FixturePerson } from '../helpers/seeded.js';
import { insertRefund } from './refunds.js';

// add-payroll-runs task 3.12 — the rows of the Calculate scenarios: a run with its own `calculated_at`, the
// EARN and REVERSAL lines of a frozen run, and a refund item at a given instant. Salaries, assignments, sale
// lines, leaves and receivables come from `salaries.ts`, `commission.ts`, `leaves.ts` and `receivables.ts`.
// Test data only; every row meets the DB Part 5 checks.

const { users, employees } = FIXTURE_IDS;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const day = (value: string): Date => new Date(`${value}T00:00:00Z`);

/** A run of any status; the status-dependent columns (payroll_runs_status_fields_chk) follow it. */
export async function buildPayrollRun(
  prisma: PrismaService,
  spec: {
    readonly start: string;
    readonly end: string;
    readonly status?: 0 | 1 | 2 | 3 | 4 | 5;
    /** `calculated_at` of a run in status 2 – 5; 05/Oct/2026 10:00 AM unless given. */
    readonly calculatedAt?: Date;
  },
): Promise<string> {
  const id = randomUUID();
  const status = spec.status ?? 1;
  const at = spec.calculatedAt ?? new Date('2026-10-05T10:00:00+06:30');
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  await prisma.payroll_runs.create({
    data: {
      id,
      company_id: company.id,
      period_start: day(spec.start),
      period_end: day(spec.end),
      status,
      created_by_user_id: users.E001,
      ...(status >= 2 && status <= 5
        ? { rules_snapshot: {}, calculated_at: at, calculated_by_user_id: users.E001 }
        : {}),
      ...(status >= 3 && status <= 5 ? { finalized_at: at, finalized_by_user_id: users.E001 } : {}),
      ...(status >= 4 && status <= 5 ? { published_at: at, published_by_user_id: users.E001 } : {}),
      ...(status === 5 ? { paid_at: at, paid_by_user_id: users.E001 } : {}),
      ...(status === 0 ? { cancelled_at: at } : {}),
    },
  });
  return id;
}

/** The result of `assignment` in `run` (made when missing; its sums grow by this line) and one of its lines. */
async function addToResult(
  prisma: PrismaService,
  spec: {
    readonly run: string;
    readonly employee: FixturePerson;
    readonly assignment: string;
    readonly base: bigint;
    readonly commission: bigint;
  },
): Promise<string> {
  const found = await prisma.commission_results.findFirst({
    where: { payroll_run_id: spec.run, employee_commission_plan_id: spec.assignment },
    select: { id: true },
  });
  if (found !== null) {
    await prisma.commission_results.update({
      where: { id: found.id },
      data: {
        commissionable_amount: { increment: spec.base > 0n ? spec.base : 0n },
        commission_amount: { increment: spec.commission > 0n ? spec.commission : 0n },
      },
    });
    return found.id;
  }
  const id = randomUUID();
  await prisma.commission_results.create({
    data: {
      id,
      payroll_run_id: spec.run,
      employee_id: employees[spec.employee],
      employee_commission_plan_id: spec.assignment,
      commissionable_amount: spec.base > 0n ? spec.base : 0n,
      commission_amount: spec.commission > 0n ? spec.commission : 0n,
    },
  });
  return id;
}

/** An EARN line of a sale line in `run` (rate 15.0000 % unless given). */
export async function buildEarnLine(
  prisma: PrismaService,
  spec: {
    readonly run: string;
    readonly employee: FixturePerson;
    readonly assignment: string;
    readonly saleItem: string;
    readonly branch: string;
    readonly base: number;
    readonly commission: number;
    readonly rate?: number;
  },
): Promise<string> {
  const result = await addToResult(prisma, {
    ...spec,
    base: BigInt(spec.base),
    commission: BigInt(spec.commission),
  });
  const id = randomUUID();
  await prisma.commission_result_lines.create({
    data: {
      id,
      commission_result_id: result,
      kind: 1,
      sale_item_id: spec.saleItem,
      branch_id: spec.branch,
      base_amount: BigInt(spec.base),
      rate_percent: spec.rate ?? 15,
      commission_amount: BigInt(spec.commission),
    },
  });
  return id;
}

/** A REVERSAL line (base and commission below 0) of a refund item, hanging on `original`. */
export async function buildReversalLine(
  prisma: PrismaService,
  spec: {
    readonly run: string;
    readonly employee: FixturePerson;
    readonly assignment: string;
    readonly original: string;
    readonly refundItem: string;
    readonly branch: string;
    readonly base: number;
    readonly commission: number;
    readonly rate?: number;
  },
): Promise<void> {
  const result = await addToResult(prisma, { ...spec, base: 0n, commission: 0n });
  await prisma.commission_result_lines.create({
    data: {
      id: randomUUID(),
      commission_result_id: result,
      kind: 2,
      refund_item_id: spec.refundItem,
      original_line_id: spec.original,
      branch_id: spec.branch,
      base_amount: BigInt(spec.base),
      rate_percent: spec.rate ?? 15,
      commission_amount: BigInt(spec.commission),
    },
  });
}

let refundSeq = 60_000;

/** A refund item of `amount` on a sale line, recorded at `at`; returns the refund and the item ids. */
export async function buildRefundItem(
  prisma: PrismaService,
  spec: {
    readonly saleId: string;
    readonly itemId: string;
    readonly branch: string;
    readonly amount: number;
    readonly at: Date;
  },
): Promise<{ refundId: string; refundItemId: string }> {
  refundSeq += 1;
  const [year = '2026', month = '01'] = businessDateOf(spec.at).split('-');
  const refundId = await insertRefund(prisma, {
    saleId: spec.saleId,
    branch: spec.branch,
    kind: RefundKind.SALE_REFUND,
    amount: BigInt(spec.amount) as Mmk,
    receipt: `B3-RF-${year}-${MONTHS[Number(month) - 1]}-${String(refundSeq).padStart(5, '0')}`,
    at: spec.at,
    items: [{ saleItemId: spec.itemId, quantity: 1, amount: BigInt(spec.amount) as Mmk }],
  });
  const item = await prisma.refund_items.findFirstOrThrow({
    where: { refund_id: refundId },
    select: { id: true },
  });
  return { refundId, refundItemId: item.id };
}
