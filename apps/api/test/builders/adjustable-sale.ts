import { randomUUID } from 'node:crypto';

import { SaleItemLineType, SaleStatus, VisitStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-sale-adjustments — a FINISHED sale at B3 built the way FINISH leaves it, for the adjustment tests:
// a FINISHED visit of the first line's performer, the lines and payments first, then status 2 with the
// receipt fields. Test data only (spec-fixtures SA, SB, SC of the refunds spec). The same sequence as
// effective-sale.int.test.ts, with the visit and the business date as options.

const { branches, employees, services, users } = FIXTURE_IDS;
let receiptCounter = 100;

export interface LineSpec {
  readonly type: SaleItemLineType;
  readonly price: bigint;
  readonly performer: string | null;
  readonly service?: string;
  readonly removed?: boolean;
}

export interface PaymentSpec {
  readonly method: 'CASH' | 'KBZPAY';
  readonly amount: bigint;
  readonly reference?: string;
  readonly collector: string;
  readonly voided?: boolean;
}

export interface AdjustableSale {
  readonly saleId: string;
  readonly items: string[];
  readonly payments: string[];
}

/** SA: Ko Aung, Haircut 10,000 + Shave 3,000 + Hair wash 2,000 = 15,000. */
export const SA_LINES: readonly LineSpec[] = [
  {
    type: SaleItemLineType.SERVICE,
    price: 10_000n,
    performer: employees.E004,
    service: services.HAIRCUT,
  },
  {
    type: SaleItemLineType.SERVICE,
    price: 3_000n,
    performer: employees.E004,
    service: services.SHAVE,
  },
  {
    type: SaleItemLineType.SERVICE,
    price: 2_000n,
    performer: employees.E004,
    service: services.HAIR_WASH,
  },
];

export async function adjustableSale(
  prisma: PrismaService,
  spec: {
    readonly lines: readonly LineSpec[];
    readonly payments: readonly PaymentSpec[];
    readonly businessDate?: string;
    /** A FINISHED visit for the sale (default); false = a sale without a visit. */
    readonly visit?: boolean;
    readonly customer?: string | null;
  },
): Promise<AdjustableSale> {
  const date = spec.businessDate ?? '2026-10-05';
  const finishedAt = new Date(`${date}T10:42:00+06:30`);
  const performer = spec.lines[0]?.performer ?? employees.E004;
  const withVisit = spec.visit !== false;
  const visitId = withVisit ? randomUUID() : null;
  if (visitId !== null) {
    await prisma.visits.create({
      data: {
        id: visitId,
        client_request_id: randomUUID(),
        branch_id: branches.B3,
        performed_by_employee_id: performer,
        started_by_user_id: users.E004,
        started_at: new Date(`${date}T10:00:00+06:30`),
        business_date: new Date(`${date}T00:00:00Z`),
        status: VisitStatus.FINISHED,
        completed_at: finishedAt,
        completed_by_user_id: users.E004,
        finished_at: finishedAt,
      },
    });
  }
  const saleId = randomUUID();
  await prisma.sales.create({
    data: {
      id: saleId,
      client_request_id: randomUUID(),
      branch_id: branches.B3,
      visit_id: visitId,
      customer_id: spec.customer ?? null,
    },
  });
  const items: string[] = [];
  for (const [index, line] of spec.lines.entries()) {
    const id = randomUUID();
    items.push(id);
    await prisma.sale_items.create({
      data: {
        id,
        sale_id: saleId,
        sort_order: index + 1,
        line_type: line.type,
        service_id: line.service ?? null,
        performed_by_employee_id: line.performer,
        description_mm: 'Test line',
        quantity: 1,
        list_price_amount: line.price,
        unit_price_amount: line.price,
        ...(line.removed === true
          ? {
              removed_at: new Date(`${date}T10:30:00+06:30`),
              removed_by_user_id: users.E004,
              removed_reason: 'Removed before FINISH',
            }
          : {}),
      },
    });
  }
  const methods = await prisma.payment_methods.findMany({ select: { id: true, code: true } });
  const payments: string[] = [];
  for (const payment of spec.payments) {
    const id = randomUUID();
    payments.push(id);
    await prisma.payments.create({
      data: {
        id,
        client_request_id: randomUUID(),
        sale_id: saleId,
        payment_method_id: methods.find((method) => method.code === payment.method)?.id ?? '',
        amount: payment.amount,
        external_reference: payment.reference ?? null,
        collected_by_employee_id: payment.collector,
        received_at: new Date(`${date}T10:41:00+06:30`),
        recorded_by_user_id: users.E004,
        ...(payment.voided === true
          ? {
              voided_at: new Date(`${date}T10:41:30+06:30`),
              voided_by_user_id: users.E004,
              void_reason: 'Wrong amount',
            }
          : {}),
      },
    });
  }
  const total = spec.lines
    .filter((line) => line.removed !== true)
    .reduce((sum, line) => sum + line.price, 0n);
  receiptCounter += 1;
  await prisma.sales.update({
    where: { id: saleId },
    data: {
      status: SaleStatus.FINISHED,
      subtotal_amount: total,
      total_amount: total,
      receipt_number: `B3-2026-OCT-${String(receiptCounter).padStart(5, '0')}`,
      receipt_year: 2026,
      receipt_month: 10,
      receipt_seq: receiptCounter,
      finished_at: finishedAt,
      finished_by_user_id: users.E004,
      business_date: new Date(`${date}T00:00:00Z`),
    },
  });
  return { saleId, items, payments };
}
