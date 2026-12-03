import { randomUUID } from 'node:crypto';

import {
  DiscountRequestStatus,
  DiscountType,
  LateEntryReason,
  type Mmk,
  ProxyReason,
  RefundKind,
  SaleAdjustmentType,
  SaleStatus,
  VisitStatus,
  businessDateOf,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import type { Tx } from '../../src/common/database/transaction-runner.js';
import type { FixturePerson } from '../helpers/seeded.js';
import { addCustomer } from './customers.js';
import { incompleteVisit } from './sales.js';

// add-reports-sales task 1.11 (design "Scenario rows") — the sales-side rows S1 – S6, F1, A1, O1 and X1 written
// directly, with their lines, payments, refund, adjustment and discount request, so the report tests of the later
// parts start from the same figures: services 35,000 · products 12,000 · refunds 8,000 · net 39,000 at B3 on
// 05/Oct, 45,000 for the company, 53,000 for October to date. Test data only, never seeded. The rows meet the
// Part 4 checks; a FINISHED sale takes its lines while OPEN (the finished guard refuses a new line afterwards).
// The closing and cash rows C1 – C4, CO1, CO2 and CR1 come with report ⑤ (part D), on #43 / #44.

const { users, employees, branches, services, products, customers } = FIXTURE_IDS;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** Minutes after midnight MMT of a day, as the instant (`mmt('2026-10-05', '10:42')`). */
export const mmt = (day: string, time: string): Date => new Date(`${day}T${time}:00+06:30`);
const dateColumn = (at: Date): Date => new Date(`${businessDateOf(at)}T00:00:00Z`);

type Person = Extract<FixturePerson, 'E001' | 'E002' | 'E003' | 'E004' | 'E005' | 'E006' | 'E007'>;
type Method = 'CASH' | 'KBZPAY';

export interface Line {
  readonly service?: keyof typeof services;
  readonly product?: keyof typeof products;
  readonly name: string;
  readonly price: number;
  /** The performer of a SERVICE line. */
  readonly by?: Person;
  /** A TRANSPORT_FEE line: no service, product or performer, no discount (D-SVC-06). */
  readonly transport?: boolean;
  readonly discount?: number;
  /** add-pnl: a line removed while the sale was OPEN (`removed_at` set); it is in no subtotal or total. */
  readonly removed?: boolean;
}

interface PaymentSpec {
  readonly method: Method;
  readonly amount: number;
  readonly by: Person;
  readonly reference?: string;
  readonly verifiedBy?: { readonly person: Person; readonly at: Date };
}

export interface Row {
  readonly receipt: string;
  readonly branch: string;
  readonly at: Date;
  readonly lines: readonly Line[];
  readonly payments: readonly PaymentSpec[];
  readonly customer?: string | null;
  readonly discountCodeId?: string;
  /** A visit: who performed, who recorded, when it was started; omitted = a product-only sale. */
  readonly visit?: {
    readonly performer: Person;
    readonly recordedBy?: Person;
    readonly startedAt: Date;
    readonly late?: { readonly reason: number };
    readonly proxyReason?: number;
  };
  readonly open?: boolean;
  /** add-pnl: `service_charge_amount` and `tax_amount` of the sale; the total adds both (`sales_amounts_chk`). */
  readonly serviceCharge?: number;
  readonly tax?: number;
  /** add-pnl: a CANCELLED sale (status 0) instead of a FINISHED one; it has no receipt number. */
  readonly cancelled?: boolean;
}

function receiptParts(receipt: string): { year: number; month: number; seq: number } {
  const match = /-(\d{4})-([A-Z]{3})-(\d{5,})$/.exec(receipt);
  if (match === null) throw new Error(`Not a receipt number: ${receipt}`);
  return {
    year: Number(match[1]),
    month: MONTHS.indexOf(match[2] ?? '') + 1,
    seq: Number(match[3]),
  };
}

async function methodId(prisma: Tx, code: Method): Promise<string> {
  return (await prisma.payment_methods.findFirstOrThrow({ where: { code }, select: { id: true } }))
    .id;
}

export interface BuiltSale {
  readonly saleId: string;
  readonly visitId: string | null;
  readonly items: readonly string[];
  readonly payments: readonly string[];
}

/** One sale: visit, OPEN sale with lines, then FINISHED with its receipt, then its payments. */
export async function reportSale(prisma: Tx, row: Row): Promise<BuiltSale> {
  const active = row.lines.filter((line) => line.removed !== true);
  const subtotal = active.reduce((sum, line) => sum + line.price, 0);
  const discount = active.reduce((sum, line) => sum + (line.discount ?? 0), 0);
  const total = subtotal - discount + (row.serviceCharge ?? 0) + (row.tax ?? 0);
  const recorder = users[row.visit?.recordedBy ?? row.visit?.performer ?? 'E001'];
  let visitId: string | null = null;
  if (row.visit !== undefined) {
    visitId = randomUUID();
    const finished = row.visit.startedAt.getTime() + 20 * 60_000;
    await prisma.visits.create({
      data: {
        id: visitId,
        client_request_id: randomUUID(),
        branch_id: row.branch,
        performed_by_employee_id: employees[row.visit.performer],
        proxy_reason: row.visit.proxyReason ?? null,
        started_at: row.visit.startedAt,
        started_by_user_id: recorder,
        business_date: dateColumn(row.visit.startedAt),
        status: row.open === true ? VisitStatus.STARTED : VisitStatus.FINISHED,
        ...(row.open === true
          ? {}
          : {
              completed_at: new Date(finished),
              completed_by_user_id: recorder,
              finished_at: new Date(Math.max(finished, row.at.getTime())),
            }),
        is_late_entry: row.visit.late !== undefined,
        late_entry_reason: row.visit.late?.reason ?? null,
      },
    });
  }
  const saleId = randomUUID();
  await prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: row.branch,
      visit_id: visitId,
      customer_id: row.customer ?? null,
      status: SaleStatus.OPEN,
    },
  });
  const items: string[] = [];
  let order = 1;
  for (const line of row.lines) {
    const id = randomUUID();
    items.push(id);
    await prisma.sale_items.create({
      data: {
        id,
        sale_id: saleId,
        sort_order: order++,
        line_type: line.transport === true ? 3 : line.service !== undefined ? 1 : 2,
        service_id: line.service === undefined ? null : services[line.service],
        product_id: line.product === undefined ? null : products[line.product],
        performed_by_employee_id: line.by === undefined ? null : employees[line.by],
        description_mm: line.name,
        description_en: line.name,
        quantity: 1,
        list_price_amount: BigInt(line.price),
        unit_price_amount: BigInt(line.price),
        line_discount_amount: BigInt(line.discount ?? 0),
        ...(line.removed === true
          ? { removed_at: row.at, removed_by_user_id: recorder, removed_reason: 'Added by mistake' }
          : {}),
      },
    });
  }
  if (row.open === true) return { saleId, visitId, items, payments: [] };
  if (row.cancelled === true) {
    await prisma.sales.update({
      where: { id: saleId },
      data: { status: SaleStatus.CANCELLED, cancelled_at: row.at },
    });
    return { saleId, visitId, items, payments: [] };
  }
  const parts = receiptParts(row.receipt);
  await prisma.sales.update({
    where: { id: saleId },
    data: {
      status: SaleStatus.FINISHED,
      subtotal_amount: BigInt(subtotal),
      discount_amount: BigInt(discount),
      discount_code_id: row.discountCodeId ?? null,
      service_charge_amount: BigInt(row.serviceCharge ?? 0),
      tax_amount: BigInt(row.tax ?? 0),
      total_amount: BigInt(total),
      receipt_number: row.receipt,
      receipt_year: parts.year,
      receipt_month: parts.month,
      receipt_seq: parts.seq,
      finished_at: row.at,
      finished_by_user_id: recorder,
      business_date: dateColumn(row.at),
    },
  });
  const payments: string[] = [];
  for (const payment of row.payments) {
    const id = randomUUID();
    payments.push(id);
    await prisma.payments.create({
      data: {
        id,
        client_request_id: randomUUID(),
        sale_id: saleId,
        payment_method_id: await methodId(prisma, payment.method),
        amount: BigInt(payment.amount),
        collected_by_employee_id: employees[payment.by],
        received_at: row.at,
        recorded_by_user_id: recorder,
        external_reference: payment.reference ?? null,
        verified_at: payment.verifiedBy?.at ?? null,
        verified_by_user_id:
          payment.verifiedBy === undefined ? null : users[payment.verifiedBy.person],
      },
    });
  }
  return { saleId, visitId, items, payments };
}

export interface Scenario {
  readonly s1: BuiltSale;
  readonly s2: BuiltSale;
  readonly s3: BuiltSale;
  readonly s4: BuiltSale;
  readonly s5: BuiltSale;
  readonly s6: BuiltSale;
  readonly o1: BuiltSale;
  readonly x1VisitId: string;
  readonly refundId: string;
  readonly koPhyo: string;
  readonly regular10: string;
}

/** The scenario rows S1 – S6, F1, A1, O1 and X1 of design.md on the seeded fixture people (B1, B3). */
export async function seedSalesScenario(prisma: PrismaService): Promise<Scenario> {
  const { B1, B3 } = branches;
  const koPhyo = await addCustomer(prisma, 'KO_PHYO');
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const regular10 = randomUUID();
  await prisma.discount_codes.create({
    data: {
      id: regular10,
      company_id: company.id,
      code: 'REGULAR10',
      name_mm: 'REGULAR10',
      discount_type: DiscountType.PERCENT,
      discount_percent: 10,
      created_by_user_id: users.E001,
    },
  });
  const s1 = await reportSale(prisma, {
    receipt: 'B3-2026-OCT-00001',
    branch: B3,
    at: mmt('2026-10-04', '15:00'),
    customer: customers.MA_SU,
    visit: { performer: 'E005', startedAt: mmt('2026-10-04', '14:40') },
    lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E005' }],
    payments: [{ method: 'CASH', amount: 8_000, by: 'E005' }],
  });
  const s2 = await reportSale(prisma, {
    receipt: 'B3-2026-OCT-00002',
    branch: B3,
    at: mmt('2026-10-05', '10:42'),
    customer: customers.MA_SU,
    visit: { performer: 'E004', startedAt: mmt('2026-10-05', '10:15') },
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 10_000, by: 'E004' },
      { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E004' },
      { service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E004' },
    ],
    payments: [
      {
        method: 'KBZPAY',
        amount: 15_000,
        by: 'E004',
        reference: 'KBZ0001234567',
        verifiedBy: { person: 'E002', at: mmt('2026-10-05', '17:00') },
      },
    ],
  });
  const s4 = await reportSale(prisma, {
    receipt: 'B3-2026-OCT-00003',
    branch: B3,
    at: mmt('2026-10-05', '13:00'),
    customer: koPhyo,
    discountCodeId: regular10,
    visit: {
      performer: 'E004',
      recordedBy: 'E005',
      startedAt: mmt('2026-10-05', '12:40'),
      proxyReason: ProxyReason.PHONE_UNAVAILABLE,
    },
    lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 10_000, by: 'E004', discount: 1_000 }],
    payments: [{ method: 'CASH', amount: 9_000, by: 'E005' }],
  });
  const s3 = await reportSale(prisma, {
    receipt: 'B3-2026-OCT-00004',
    branch: B3,
    at: mmt('2026-10-05', '13:30'),
    customer: null,
    visit: {
      performer: 'E005',
      startedAt: mmt('2026-10-05', '11:30'),
      late: { reason: LateEntryReason.INTERNET_OUTAGE },
    },
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E005' },
      { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E005' },
    ],
    payments: [
      { method: 'CASH', amount: 5_000, by: 'E005' },
      { method: 'KBZPAY', amount: 6_000, by: 'E005', reference: 'KBZ0001234568' },
    ],
  });
  await prisma.discount_requests.create({
    data: {
      id: randomUUID(),
      sale_id: s3.saleId,
      requested_by_user_id: users.E005,
      requested_at: mmt('2026-10-05', '13:32'),
      discount_type: DiscountType.PERCENT,
      discount_percent: 10,
      reason: 'Regular customer',
      status: DiscountRequestStatus.REJECTED,
      decided_by_user_id: users.E002,
      decided_at: mmt('2026-10-05', '13:35'),
    },
  });
  const s5 = await reportSale(prisma, {
    receipt: 'B3-2026-OCT-00005',
    branch: B3,
    at: mmt('2026-10-05', '14:00'),
    customer: null,
    lines: [{ product: 'POMADE', name: 'Pomade', price: 12_000 }],
    payments: [{ method: 'CASH', amount: 12_000, by: 'E002' }],
  });
  const s6 = await reportSale(prisma, {
    receipt: 'B1-2026-OCT-00001',
    branch: B1,
    at: mmt('2026-10-05', '12:00'),
    customer: null,
    visit: { performer: 'E006', startedAt: mmt('2026-10-05', '11:40') },
    lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 6_000, by: 'E006' }],
    payments: [{ method: 'CASH', amount: 6_000, by: 'E006' }],
  });
  const o1 = await reportSale(prisma, {
    receipt: 'B3-OPEN',
    branch: B3,
    at: mmt('2026-10-05', '15:30'),
    open: true,
    visit: { performer: 'E005', startedAt: mmt('2026-10-05', '15:20') },
    lines: [{ service: 'HAIR_WASH', name: 'Hair wash', price: 2_000, by: 'E005' }],
    payments: [],
  });
  const x1VisitId = await incompleteVisit(prisma, {
    branch: B3,
    performer: 'E004',
    startedAt: mmt('2026-10-05', '15:00'),
  });
  // F1 — a kind 1 refund of S1's Haircut line on 05/Oct 4:00 PM, cash, by U Kyaw Zin.
  const refundId = randomUUID();
  const refundedAt = mmt('2026-10-05', '16:00');
  await prisma.refunds.create({
    data: {
      id: refundId,
      client_request_id: randomUUID(),
      sale_id: s1.saleId,
      branch_id: B3,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: await methodId(prisma, 'CASH'),
      amount: 8_000n as Mmk,
      reason: 'Customer unhappy',
      refund_receipt_number: 'B3-RF-2026-OCT-00001',
      receipt_year: 2026,
      receipt_month: 10,
      receipt_seq: 1,
      business_date: dateColumn(refundedAt),
      refunded_at: refundedAt,
      refunded_by_user_id: users.E001,
    },
  });
  await prisma.refund_items.create({
    data: {
      id: randomUUID(),
      refund_id: refundId,
      sale_item_id: s1.items[0] ?? '',
      quantity: 1,
      amount: 8_000n,
    },
  });
  // A1 — an OTHER adjustment on S2 by U Kyaw Zin at 5:30 PM.
  await prisma.sale_adjustments.create({
    data: {
      id: randomUUID(),
      sale_id: s2.saleId,
      adjustment_type: SaleAdjustmentType.OTHER,
      reason: 'Customer asked for a copy',
      adjusted_by_user_id: users.E001,
      adjusted_at: mmt('2026-10-05', '17:30'),
    },
  });
  return { s1, s2, s3, s4, s5, s6, o1, x1VisitId, refundId, koPhyo, regular10 };
}
