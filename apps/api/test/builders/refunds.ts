import { randomUUID } from 'node:crypto';

import { type Mmk, type RefundKind, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-refunds — refunds written directly, as a builder of the read tests (spec "Fixture builders": A refund
// is made at 3:15 PM on 05/Oct/2026 by U Kyaw Zin unless said). Each row meets the Part 4 checks: the RF
// number and its year / month / sequence columns agree, the business date is the MMT date of `refunded_at`.

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export interface RefundSpec {
  readonly saleId: string;
  readonly branch: string;
  readonly kind: RefundKind;
  readonly amount: Mmk;
  /** `B3-RF-2026-OCT-00002`; the year, month and sequence columns are read from it. */
  readonly receipt: string;
  readonly reason?: string;
  readonly at?: Date;
  readonly method?: 'CASH' | 'KBZPAY';
  readonly reference?: string | null;
  readonly refundedBy?: string;
  /** The lines of a kind 1 refund: `{ sale_item_id, quantity, amount }`. */
  readonly items?: readonly { saleItemId: string; quantity: number; amount: Mmk }[];
}

/** Writes one refund and its items; returns its id. */
export async function insertRefund(prisma: PrismaService, spec: RefundSpec): Promise<string> {
  const match = /-(\d{4})-([A-Z]{3})-(\d{5,})$/.exec(spec.receipt);
  if (match === null) throw new Error(`Not an RF number: ${spec.receipt}`);
  const at = spec.at ?? new Date('2026-10-05T15:15:00+06:30');
  const method = await prisma.payment_methods.findFirstOrThrow({
    where: { code: spec.method ?? 'CASH' },
    select: { id: true },
  });
  const id = randomUUID();
  await prisma.refunds.create({
    data: {
      id,
      client_request_id: randomUUID(),
      sale_id: spec.saleId,
      branch_id: spec.branch,
      kind: spec.kind,
      payment_method_id: method.id,
      amount: spec.amount,
      external_reference: spec.reference ?? null,
      reason: spec.reason ?? 'Customer unhappy with the shave',
      refund_receipt_number: spec.receipt,
      receipt_year: Number(match[1]),
      receipt_month: MONTHS.indexOf(match[2] ?? '') + 1,
      receipt_seq: Number(match[3]),
      business_date: new Date(`${businessDateOf(at)}T00:00:00Z`),
      refunded_at: at,
      refunded_by_user_id: spec.refundedBy ?? FIXTURE_IDS.users.E001,
    },
  });
  for (const item of spec.items ?? []) {
    await prisma.refund_items.create({
      data: {
        id: randomUUID(),
        refund_id: id,
        sale_item_id: item.saleItemId,
        quantity: item.quantity,
        amount: item.amount,
      },
    });
  }
  return id;
}
