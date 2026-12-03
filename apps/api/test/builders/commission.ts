import { randomUUID } from 'node:crypto';

import {
  CommissionPlanStatus,
  PayrollRunStatus,
  RefundKind,
  SaleAdjustmentType,
  SaleItemLineType,
  SaleStatus,
  businessDateOf,
  type Mmk,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { FixturePerson } from '../helpers/seeded.js';

// add-commission-plans tasks 1.8 and 1.9 (design D10 · spec-fixtures §2): the Part 5 rows that the later parts
// write, inserted directly so the reads, the preview and the payroll checks can be tested first. Each builder
// writes only the rows it names and meets the DB Part 4 / Part 5 checks. Test data only.

const { users, employees, services, products } = FIXTURE_IDS;
const ADMIN = users.E001;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** The MMT `date` column of an instant (the business date, CG-TIME-02). */
const dateColumn = (at: Date): Date => new Date(`${businessDateOf(at)}T00:00:00Z`);
const dayColumn = (day: string): Date => new Date(`${day}T00:00:00Z`);

async function companyId(prisma: PrismaService): Promise<string> {
  return (await prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
}

export interface TierSpec {
  readonly from: Mmk | number;
  readonly to: Mmk | number | null;
  readonly rate: number;
}

/** "Point ပုံမှန်" tiers (the base seed) and the tiers of the two scenario plans of the brief. */
export const POINT_TIERS: readonly TierSpec[] = [
  { from: 0, to: 2_250_000, rate: 15 },
  { from: 2_250_000, to: null, rate: 20 },
];
export const POINT_V2_TIERS: readonly TierSpec[] = [
  { from: 0, to: 2_000_000, rate: 15 },
  { from: 2_000_000, to: null, rate: 22 },
];
export const FLAT_TIERS: readonly TierSpec[] = [{ from: 0, to: null, rate: 12.5 }];

/** A plan with its tiers (`tier_order` 1 … n); "Point v2" with its two tiers unless given. */
export async function buildCommissionPlan(
  prisma: PrismaService,
  spec: {
    readonly name?: string;
    readonly nameEn?: string | null;
    readonly tiers?: readonly TierSpec[];
    readonly status?: CommissionPlanStatus;
    readonly archivedAt?: Date | null;
    readonly at?: Date;
  } = {},
): Promise<{ planId: string; tierIds: string[] }> {
  const planId = randomUUID();
  const at = spec.at ?? new Date('2026-10-05T10:00:00.123+06:30');
  await prisma.commission_plans.create({
    data: {
      id: planId,
      company_id: await companyId(prisma),
      name_mm: spec.name ?? 'Point v2',
      name_en: spec.nameEn ?? null,
      status: spec.status ?? CommissionPlanStatus.ACTIVE,
      created_at: at,
      updated_at: at,
      archived_at: spec.archivedAt ?? null,
    },
  });
  const tierIds: string[] = [];
  for (const [index, tier] of (spec.tiers ?? POINT_V2_TIERS).entries()) {
    const id = randomUUID();
    await prisma.commission_plan_tiers.create({
      data: {
        id,
        commission_plan_id: planId,
        tier_order: index + 1,
        from_amount: tier.from,
        to_amount: tier.to,
        rate_percent: tier.rate,
      },
    });
    tierIds.push(id);
  }
  return { planId, tierIds };
}

/** An assignment of a plan to an employee: all branches unless `branch` is given; open unless `to` is given. */
export async function buildAssignment(
  prisma: PrismaService,
  spec: {
    readonly employee: FixturePerson;
    readonly plan: string;
    /** `YYYY-MM-DD`. */
    readonly from: string;
    readonly to?: string | null;
    readonly branch?: string | null;
    readonly note?: string | null;
    readonly archive?: { readonly reason: string; readonly at?: Date };
  },
): Promise<string> {
  const id = randomUUID();
  await prisma.employee_commission_plans.create({
    data: {
      id,
      employee_id: employees[spec.employee],
      commission_plan_id: spec.plan,
      branch_id: spec.branch ?? null,
      effective_from: dayColumn(spec.from),
      effective_to: spec.to === undefined || spec.to === null ? null : dayColumn(spec.to),
      assigned_by_user_id: ADMIN,
      note: spec.note ?? null,
      ...(spec.archive === undefined
        ? {}
        : {
            archived_at: spec.archive.at ?? new Date('2026-10-05T09:30:00+06:30'),
            archived_by_user_id: ADMIN,
            archive_reason: spec.archive.reason,
          }),
    },
  });
  return id;
}

/** A run of the period with a status that freezes it: FINALIZED (3), PUBLISHED (4) or PAID (5). */
export async function buildFinalizedRun(
  prisma: PrismaService,
  spec: {
    /** `YYYY-MM-DD` — September 2026 unless given. */
    readonly start?: string;
    readonly end?: string;
    readonly status?: 0 | 1 | 2 | 3 | 4 | 5;
  } = {},
): Promise<string> {
  const id = randomUUID();
  const status = spec.status ?? PayrollRunStatus.FINALIZED;
  const at = new Date('2026-10-02T10:00:00+06:30');
  const calculated = status >= 2;
  await prisma.payroll_runs.create({
    data: {
      id,
      company_id: await companyId(prisma),
      period_start: dayColumn(spec.start ?? '2026-09-01'),
      period_end: dayColumn(spec.end ?? '2026-09-30'),
      status,
      created_by_user_id: ADMIN,
      ...(calculated
        ? { rules_snapshot: {}, calculated_at: at, calculated_by_user_id: ADMIN }
        : {}),
      ...(status >= 3 ? { finalized_at: at, finalized_by_user_id: ADMIN } : {}),
      ...(status >= 4 ? { published_at: at, published_by_user_id: ADMIN } : {}),
      ...(status === 5 ? { paid_at: at, paid_by_user_id: ADMIN } : {}),
      ...(status === 0 ? { cancelled_at: at } : {}),
    },
  });
  return id;
}

/** A `commission_results` row that links a run to an assignment (what makes the assignment "used"). */
export async function buildCommissionResult(
  prisma: PrismaService,
  spec: {
    readonly run: string;
    readonly employee: FixturePerson;
    readonly assignment: string;
    readonly base?: Mmk | number;
    readonly commission?: Mmk | number;
  },
): Promise<string> {
  const id = randomUUID();
  await prisma.commission_results.create({
    data: {
      id,
      payroll_run_id: spec.run,
      employee_id: employees[spec.employee],
      employee_commission_plan_id: spec.assignment,
      commissionable_amount: spec.base ?? 0,
      commission_amount: spec.commission ?? 0,
    },
  });
  return id;
}

let receiptSeq = 80_000;

function receipt(branchCode: string, at: Date, refund: boolean): string {
  const [year = '2026', month = '01'] = businessDateOf(at).split('-');
  receiptSeq += 1;
  const code = `${branchCode}${refund ? '-RF' : ''}-${year}-${MONTHS[Number(month) - 1]}`;
  return `${code}-${String(receiptSeq).padStart(5, '0')}`;
}

function receiptParts(at: Date): { year: number; month: number; seq: number } {
  const [year = '2026', month = '01'] = businessDateOf(at).split('-');
  return { year: Number(year), month: Number(month), seq: receiptSeq };
}

export interface SaleLineSpec {
  readonly branch: string;
  /** The branch code of the receipt number (`B3`). */
  readonly branchCode?: string;
  readonly employee: FixturePerson;
  readonly lineType?: SaleItemLineType;
  /** The unit price; the line total is `amount - discount`. */
  readonly amount: Mmk | number;
  readonly discount?: Mmk | number;
  readonly status?: SaleStatus;
  /** The finish instant (MMT) of a FINISHED sale. */
  readonly finishedAt?: Date;
  /** The line is removed (D-VIS-05) before the sale finishes. */
  readonly removed?: boolean;
  /** A refund item of this amount on the line (a refund of the sale is written with it). */
  readonly refund?: Mmk | number;
  /** A PERFORMER adjustment moving the line to this person. */
  readonly performerAdjustment?: FixturePerson;
}

/** One sale with one line; returns the sale, the line and, when asked, the refund item and the adjustment. */
export async function buildSaleLine(
  prisma: PrismaService,
  spec: SaleLineSpec,
): Promise<{ saleId: string; itemId: string; refundItemId: string | null }> {
  const status = spec.status ?? SaleStatus.FINISHED;
  const lineType = spec.lineType ?? SaleItemLineType.SERVICE;
  const finishedAt = spec.finishedAt ?? new Date('2026-09-15T12:00:00+06:30');
  const amount = BigInt(spec.amount);
  const discount = BigInt(spec.discount ?? 0);
  const saleId = randomUUID();
  const itemId = randomUUID();
  const refundId = randomUUID();
  const refundItemId = spec.refund === undefined ? null : randomUUID();
  const branchCode = spec.branchCode ?? 'B3';
  await prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: spec.branch,
      status: SaleStatus.OPEN,
      subtotal_amount: amount,
      total_amount: amount,
    },
  });
  await prisma.sale_items.create({
    data: {
      id: itemId,
      sale_id: saleId,
      sort_order: 1,
      line_type: lineType,
      service_id: lineType === SaleItemLineType.SERVICE ? services.HAIRCUT : null,
      product_id: lineType === SaleItemLineType.PRODUCT ? products.POMADE : null,
      performed_by_employee_id:
        lineType === SaleItemLineType.SERVICE ? employees[spec.employee] : null,
      description_mm: 'Test line',
      list_price_amount: amount,
      unit_price_amount: amount,
      line_discount_amount: lineType === SaleItemLineType.TRANSPORT_FEE ? 0n : discount,
      ...(spec.removed === true
        ? { removed_at: finishedAt, removed_by_user_id: ADMIN, removed_reason: 'Test removal' }
        : {}),
    },
  });
  if (status === SaleStatus.FINISHED) {
    const number = receipt(branchCode, finishedAt, false);
    const parts = receiptParts(finishedAt);
    await prisma.sales.update({
      where: { id: saleId },
      data: {
        status,
        receipt_number: number,
        receipt_year: parts.year,
        receipt_month: parts.month,
        receipt_seq: parts.seq,
        finished_at: finishedAt,
        finished_by_user_id: ADMIN,
        business_date: dateColumn(finishedAt),
      },
    });
  } else if (status === SaleStatus.CANCELLED) {
    await prisma.sales.update({
      where: { id: saleId },
      data: { status, cancelled_at: finishedAt },
    });
  }
  if (spec.refund !== undefined && refundItemId !== null) {
    const at = new Date(finishedAt.getTime() + 24 * 3_600_000);
    const number = receipt(branchCode, at, true);
    const parts = receiptParts(at);
    const method = await prisma.payment_methods.findFirstOrThrow({
      where: { code: 'CASH' },
      select: { id: true },
    });
    await prisma.refunds.create({
      data: {
        id: refundId,
        client_request_id: randomUUID(),
        sale_id: saleId,
        branch_id: spec.branch,
        kind: RefundKind.SALE_REFUND,
        payment_method_id: method.id,
        amount: BigInt(spec.refund),
        reason: 'Test refund',
        refund_receipt_number: number,
        receipt_year: parts.year,
        receipt_month: parts.month,
        receipt_seq: parts.seq,
        business_date: dateColumn(at),
        refunded_at: at,
        refunded_by_user_id: ADMIN,
      },
    });
    await prisma.refund_items.create({
      data: {
        id: refundItemId,
        refund_id: refundId,
        sale_item_id: itemId,
        quantity: 1,
        amount: BigInt(spec.refund),
      },
    });
  }
  if (spec.performerAdjustment !== undefined) {
    await prisma.sale_adjustments.create({
      data: {
        id: randomUUID(),
        sale_id: saleId,
        adjustment_type: SaleAdjustmentType.PERFORMER,
        sale_item_id: itemId,
        new_employee_id: employees[spec.performerAdjustment],
        reason: 'Test performer change',
        adjusted_by_user_id: ADMIN,
        adjusted_at: new Date(finishedAt.getTime() + 3_600_000),
      },
    });
  }
  return { saleId, itemId, refundItemId };
}
