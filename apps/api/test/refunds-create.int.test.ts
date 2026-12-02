import { randomUUID } from 'node:crypto';

import {
  ErrorCode,
  type Mmk,
  RefundKind,
  SaleItemLineType,
  SaleStatus,
  ScopeType,
  refundSchema,
  saleSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildSaleLine } from './builders/commission.js';
import { insertRefund } from './builders/refunds.js';
import { mmt, reportSale } from './builders/report-scenario.js';
import {
  nextReceipt,
  saleA,
  saleB,
  saleC,
  saleD,
  saleF,
  saleG,
  saleH,
} from './helpers/refund-sales.js';
import { assignRole } from './helpers/roles.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds tasks 3.1 – 3.2 — POST /v1/refunds, kind 1 and the caps through HTTP (P4.RFD.02 · P4-RULE-14 ·
// D-PAY-05 · API-PERM-02 · API-PERM-03): who may refund (the code `sale.refund` at the sale's branch), which
// sales, each line's remaining amount, the server's total and the two kinds' own limits. 05/Oct/2026 3:15 PM
// at B3; U Kyaw Zin (Admin · company) refunds unless said. Fixture sales SA – SH: helpers/refund-sales.ts.
const { branches, employees, users } = FIXTURE_IDS;
const ADMIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const ZAW: FixturePerson = 'E003';
const AUNG: FixturePerson = 'E004';
const REASON = 'Customer unhappy with the shave';

let s: SeededApp;
let api: WalkinHttp;
let cash: string;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05', '15:15'));
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
}, 120_000);
afterAll(() => s.close());

interface Item {
  readonly sale_item_id: string;
  readonly amount: number;
  readonly quantity?: number;
}
const refund = (who: FixturePerson, saleId: string, items: readonly Item[], extra: object = {}) =>
  api.post(
    who,
    '/refunds',
    {
      sale_id: saleId,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      reason: REASON,
      items,
      ...extra,
    },
    randomUUID(),
  );
const returned = (
  who: FixturePerson,
  saleId: string,
  amount: number,
  reference = 'KBZ0001234569',
) =>
  api.post(
    who,
    '/refunds',
    {
      sale_id: saleId,
      kind: RefundKind.OVERPAYMENT_RETURN,
      payment_method_id: cash,
      reason: 'Duplicate KBZPay transfer of Ma Su',
      external_reference: reference,
      amount,
    },
    randomUUID(),
  );
const rowsOf = (saleId: string) => s.prisma.refunds.count({ where: { sale_id: saleId } });
const saleView = async (id: string) => {
  const res = await api.get(ADMIN, `/sales/${id}`);
  expect(res.status).toBe(200);
  return saleSchema.parse(res.body);
};

describe('A refund needs sale.refund for the sale branch (task 3.1)', () => {
  it('Scenario: The Admin refunds a B3 sale — 201, the sale branch, one item row', async () => {
    const a = await saleA(s.prisma);
    const res = await refund(ADMIN, a.saleId, [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }]);
    expect(res.status).toBe(201);
    const body = refundSchema.parse(res.body);
    expect(body).toMatchObject({
      sale_id: a.saleId,
      branch_id: branches.B3,
      kind: RefundKind.SALE_REFUND,
      amount: 3_000,
      automatic_change: false,
    });
    expect(body.refund_receipt_number).toMatch(/^B3-RF-2026-OCT-\d{5}$/);
    expect(body.refunded_by.user_id).toBe(users.E001);
    expect(body.items).toMatchObject([{ sale_item_id: a.items[1], quantity: 1, amount: 3_000 }]);
    const row = await s.prisma.refunds.findUniqueOrThrow({
      where: { id: body.id },
      include: { refund_items: true },
    });
    expect([row.branch_id, row.amount, row.reason]).toStrictEqual([branches.B3, 3_000n, REASON]);
    expect(row.refund_items).toHaveLength(1);
  });

  it('Scenario: The Manager has no refund code — 403 with context.required, no row', async () => {
    const a = await saleA(s.prisma);
    const res = await refund(HNIN, a.saleId, [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }]);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: ErrorCode.FORBIDDEN,
      context: { required: 'sale.refund' },
    });
    expect(await rowsOf(a.saleId)).toBe(0);
  });

  it('Scenario: The barber of the sale has no refund code either — 403 sale.refund', async () => {
    const a = await saleA(s.prisma);
    const res = await refund(AUNG, a.saleId, [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }]);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ context: { required: 'sale.refund' } });
    expect(await rowsOf(a.saleId)).toBe(0);
  });

  it('Scenario: The code is held for another branch — 403; at the sale branch — 201 at B3', async () => {
    const a = await saleA(s.prisma);
    const items = [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }];
    await assignRole(s.prisma, {
      name: 'Refund holder',
      employeeId: employees.E003,
      codes: ['sale.refund'],
      scope: ScopeType.BRANCHES,
      branchIds: [branches.B1],
    });
    const other = await refund(ZAW, a.saleId, items);
    expect(other.status).toBe(403);
    expect(other.body).toMatchObject({ code: ErrorCode.FORBIDDEN });
    expect(await rowsOf(a.saleId)).toBe(0);

    await assignRole(s.prisma, {
      name: 'Refund holder B3',
      employeeId: employees.E002,
      codes: ['sale.refund'],
      scope: ScopeType.BRANCHES,
      branchIds: [branches.B3],
    });
    const here = await refund(HNIN, a.saleId, items);
    expect(here.status).toBe(201);
    expect(here.body).toMatchObject({ branch_id: branches.B3 });
  });

  it('Scenario: A holder of another sale code is refused — sale.view alone is not sale.refund', async () => {
    const a = await saleA(s.prisma);
    await assignRole(s.prisma, {
      name: 'Sale viewer only',
      employeeId: employees.E006,
      codes: ['sale.view'],
      scope: ScopeType.COMPANY,
    });
    const res = await refund('E006', a.saleId, [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }]);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ context: { required: 'sale.refund' } });
  });

  it('Scenario: A sale that does not exist — 404 not_found', async () => {
    const res = await refund(ADMIN, randomUUID(), [{ sale_item_id: randomUUID(), amount: 3_000 }]);
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ code: ErrorCode.NOT_FOUND });
  });

  it('Scenario: An open sale — 409 invalid_transition with status 1, no row', async () => {
    const open = await reportSale(s.prisma, {
      receipt: nextReceipt(),
      branch: branches.B3,
      at: mmt('2026-10-05', '10:42'),
      visit: { performer: 'E004', startedAt: mmt('2026-10-05', '10:20') },
      lines: [{ service: 'HAIRCUT', name: 'Haircut', price: 10_000, by: 'E004' }],
      payments: [],
      open: true,
    });
    const res = await refund(ADMIN, open.saleId, [
      { sale_item_id: open.items[0] ?? '', amount: 1_000 },
    ]);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: ErrorCode.INVALID_TRANSITION,
      context: { status: SaleStatus.OPEN },
    });
    expect(res.body.context).not.toHaveProperty('correction_path');
    expect(await rowsOf(open.saleId)).toBe(0);
  });

  it('Scenario: A cancelled sale — 409 invalid_transition with status 0', async () => {
    const cancelled = await buildSaleLine(s.prisma, {
      branch: branches.B3,
      employee: 'E004',
      amount: 10_000,
      status: SaleStatus.CANCELLED,
    });
    const res = await refund(ADMIN, cancelled.saleId, [
      { sale_item_id: cancelled.itemId, amount: 1_000 },
    ]);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({
      code: ErrorCode.INVALID_TRANSITION,
      context: { status: SaleStatus.CANCELLED },
    });
  });
});

describe('Kind 1 caps through HTTP (task 3.2)', () => {
  it('Scenario: At the line limit and one kyat over — 6,000 + 4,000 pass, 1 more is 422', async () => {
    const a = await saleA(s.prisma);
    const haircut = a.items[0] ?? '';
    expect((await refund(ADMIN, a.saleId, [{ sale_item_id: haircut, amount: 6_000 }])).status).toBe(
      201,
    );
    expect((await refund(ADMIN, a.saleId, [{ sale_item_id: haircut, amount: 4_000 }])).status).toBe(
      201,
    );
    const over = await refund(ADMIN, a.saleId, [{ sale_item_id: haircut, amount: 1 }]);
    expect(over.status).toBe(422);
    expect(over.body).toMatchObject({
      code: ErrorCode.REFUND_EXCEEDS_REMAINING,
      context: { sale_item_id: haircut, remaining_amount: 0 },
    });
    expect(await rowsOf(a.saleId)).toBe(2);
  });

  it('Scenario: A partial amount, then the rest — both 201, each item row says quantity 1', async () => {
    const a = await saleA(s.prisma);
    const shave = a.items[1] ?? '';
    expect((await refund(ADMIN, a.saleId, [{ sale_item_id: shave, amount: 1_000 }])).status).toBe(
      201,
    );
    expect((await refund(ADMIN, a.saleId, [{ sale_item_id: shave, amount: 2_000 }])).status).toBe(
      201,
    );
    const items = await s.prisma.refund_items.findMany({ where: { sale_item_id: shave } });
    expect(items.map((item) => [item.quantity, item.amount])).toStrictEqual([
      [1, 1_000n],
      [1, 2_000n],
    ]);
    const view = await saleView(a.saleId);
    expect(view.items.find((item) => item.id === shave)?.refunded_amount).toBe(3_000);
  });

  it('Scenario: A discounted line is capped at its net — 3,000 of SD is 422 with 2,727, 2,727 is 201', async () => {
    const d = await saleD(s.prisma);
    const uses = await s.prisma.discount_code_customer_uses.count();
    const shave = d.items[1] ?? '';
    const refused = await refund(ADMIN, d.saleId, [{ sale_item_id: shave, amount: 3_000 }]);
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({
      code: ErrorCode.REFUND_EXCEEDS_REMAINING,
      context: { sale_item_id: shave, remaining_amount: 2_727 },
    });
    expect((await refund(ADMIN, d.saleId, [{ sale_item_id: shave, amount: 2_727 }])).status).toBe(
      201,
    );
    expect(await s.prisma.discount_code_customer_uses.count()).toBe(uses);
  });

  it('Scenario: A sent amount is ignored — the stored amount is the sum of the items', async () => {
    const a = await saleA(s.prisma);
    const res = await refund(ADMIN, a.saleId, [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }], {
      amount: 9_000,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: 3_000 });
  });

  it('Scenario: Two lines in one refund — 5,000 and two item rows', async () => {
    const a = await saleA(s.prisma);
    const res = await refund(ADMIN, a.saleId, [
      { sale_item_id: a.items[1] ?? '', amount: 3_000 },
      { sale_item_id: a.items[2] ?? '', amount: 2_000 },
    ]);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: 5_000 });
    expect(res.body.items).toHaveLength(2);
  });

  it('Scenario: Another sale line, no items and a negative quantity — 400 validation, nothing written', async () => {
    const a = await saleA(s.prisma);
    const b = await saleB(s.prisma);
    const foreign = await refund(ADMIN, a.saleId, [
      { sale_item_id: b.items[0] ?? '', amount: 1_000 },
    ]);
    expect(foreign.status).toBe(400);
    expect(foreign.body).toMatchObject({
      code: ErrorCode.VALIDATION,
      errors: [{ field: 'items[0].sale_item_id' }],
    });
    const none = await refund(ADMIN, a.saleId, []);
    expect(none.status).toBe(400);
    expect(none.body.errors[0]).toMatchObject({ field: 'items', code: 'too_small' });
    const negative = await refund(ADMIN, a.saleId, [
      { sale_item_id: a.items[1] ?? '', amount: 1_000, quantity: -1 },
    ]);
    expect(negative.status).toBe(400);
    expect(negative.body.errors[0]).toMatchObject({ field: 'items[0].quantity' });
    expect(await rowsOf(a.saleId)).toBe(0);
  });

  it('Scenario: A service charged too much — Shave 500 with quantity 0 is 201, 2,500 stays', async () => {
    const a = await saleA(s.prisma);
    const shave = a.items[1] ?? '';
    const res = await refund(ADMIN, a.saleId, [{ sale_item_id: shave, amount: 500, quantity: 0 }]);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: 500 });
    const item = await s.prisma.refund_items.findFirstOrThrow({ where: { sale_item_id: shave } });
    expect(item.quantity).toBe(1);
    const view = await saleView(a.saleId);
    expect(view.total_amount).toBe(15_000);
    const over = await refund(ADMIN, a.saleId, [{ sale_item_id: shave, amount: 2_501 }]);
    expect(over.body).toMatchObject({ context: { sale_item_id: shave, remaining_amount: 2_500 } });
  });

  it('Scenario: A transport fee charged too much — 1,000 of SG is 201 and the item has no performer', async () => {
    const g = await saleG(s.prisma);
    const fee = g.items[1] ?? '';
    const res = await refund(ADMIN, g.saleId, [{ sale_item_id: fee, amount: 1_000 }]);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ amount: 1_000 });
    expect(res.body.items[0]).toMatchObject({
      line_type: SaleItemLineType.TRANSPORT_FEE,
      performed_by: null,
    });
  });

  it('Scenario: A difference sale line is refunded like any other — SF names Ko Aung, SH has no performer', async () => {
    const f = await saleF(s.prisma);
    const h = await saleH(s.prisma);
    const service = await refund(ADMIN, f.saleId, [
      { sale_item_id: f.items[0] ?? '', amount: 3_000 },
    ]);
    expect(service.status).toBe(201);
    expect(service.body.items[0]).toMatchObject({
      quantity: 1,
      performed_by: { id: employees.E004 },
    });
    const fee = await refund(ADMIN, h.saleId, [{ sale_item_id: h.items[0] ?? '', amount: 1_000 }]);
    expect(fee.status).toBe(201);
    expect(fee.body.items[0]).toMatchObject({ quantity: 1, performed_by: null });
  });

  it('Scenario: Whole sale refunded — 15,000 in one request, then any further item is 422', async () => {
    const a = await saleA(s.prisma);
    const all = await refund(ADMIN, a.saleId, [
      { sale_item_id: a.items[0] ?? '', amount: 10_000 },
      { sale_item_id: a.items[1] ?? '', amount: 3_000 },
      { sale_item_id: a.items[2] ?? '', amount: 2_000 },
    ]);
    expect(all.status).toBe(201);
    expect(all.body).toMatchObject({ amount: 15_000 });
    expect((await saleView(a.saleId)).refunded_amount).toBe(15_000);
    const more = await refund(ADMIN, a.saleId, [{ sale_item_id: a.items[2] ?? '', amount: 1 }]);
    expect(more.status).toBe(422);
    expect(more.body).toMatchObject({ code: ErrorCode.REFUND_EXCEEDS_REMAINING });
  });

  it('Scenario: The change refund of SC counts for nothing — Haircut 8,000 of SC is 201', async () => {
    const c = await saleC(s.prisma);
    await insertRefund(s.prisma, {
      saleId: c.saleId,
      branch: branches.B3,
      kind: RefundKind.OVERPAYMENT_RETURN,
      amount: 2_000n as Mmk,
      receipt: 'B3-RF-2026-OCT-00900',
      reason: 'Change returned in cash',
      at: mmt('2026-10-05', '10:42'),
    });
    const res = await refund(ADMIN, c.saleId, [{ sale_item_id: c.items[0] ?? '', amount: 8_000 }]);
    expect(res.status).toBe(201);
  });
});

describe('Kind 2 limits through HTTP (tasks 3.2 and 3.8)', () => {
  it('Scenario: Limit on a cash-paid sale — 15,000 of SA is 201, 15,001 is 422 with 15,000', async () => {
    const a = await saleA(s.prisma);
    const ok = await returned(ADMIN, a.saleId, 15_000);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({
      kind: RefundKind.OVERPAYMENT_RETURN,
      automatic_change: false,
      external_reference: 'KBZ0001234569',
      items: [],
    });
    const over = await returned(ADMIN, a.saleId, 15_001);
    expect(over.status).toBe(422);
    expect(over.body).toMatchObject({
      code: ErrorCode.REFUND_EXCEEDS_REMAINING,
      context: { sale_item_id: null, remaining_amount: 15_000 },
    });
    expect(await s.prisma.refund_items.count({ where: { refunds: { sale_id: a.saleId } } })).toBe(
      0,
    );
  });

  it('Scenario: Limit on a non-cash overpaid sale — 10,001 of SC is 422 with 10,000, 10,000 is 201', async () => {
    const c = await saleC(s.prisma);
    const over = await returned(ADMIN, c.saleId, 10_001);
    expect(over.status).toBe(422);
    expect(over.body).toMatchObject({ context: { sale_item_id: null, remaining_amount: 10_000 } });
    expect((await returned(ADMIN, c.saleId, 10_000)).status).toBe(201);
  });

  it('Scenario: Kind 2 first, then the whole sale — both 201, the sale shows 15,000 (kind 1 only)', async () => {
    const a = await saleA(s.prisma);
    expect((await returned(ADMIN, a.saleId, 10_000)).status).toBe(201);
    const all = await refund(ADMIN, a.saleId, [
      { sale_item_id: a.items[0] ?? '', amount: 10_000 },
      { sale_item_id: a.items[1] ?? '', amount: 3_000 },
      { sale_item_id: a.items[2] ?? '', amount: 2_000 },
    ]);
    expect(all.status).toBe(201);
    expect((await saleView(a.saleId)).refunded_amount).toBe(15_000);
  });

  it('Scenario: Kind 1 first, then a kind 2 at the full limit — 201', async () => {
    const a = await saleA(s.prisma);
    const all = await refund(ADMIN, a.saleId, [
      { sale_item_id: a.items[0] ?? '', amount: 10_000 },
      { sale_item_id: a.items[1] ?? '', amount: 3_000 },
      { sale_item_id: a.items[2] ?? '', amount: 2_000 },
    ]);
    expect(all.status).toBe(201);
    expect((await returned(ADMIN, a.saleId, 15_000)).status).toBe(201);
  });

  it('Scenario: Wrong members for the kind — kind 2 with items or without amount is 400', async () => {
    const a = await saleA(s.prisma);
    const withItems = await api.post(
      ADMIN,
      '/refunds',
      {
        sale_id: a.saleId,
        kind: RefundKind.OVERPAYMENT_RETURN,
        payment_method_id: cash,
        reason: REASON,
        external_reference: 'KBZ0001234569',
        items: [{ sale_item_id: a.items[1] ?? '', amount: 3_000 }],
      },
      randomUUID(),
    );
    expect(withItems.status).toBe(400);
    expect(withItems.body).toMatchObject({ code: ErrorCode.VALIDATION });
    const noAmount = await api.post(
      ADMIN,
      '/refunds',
      {
        sale_id: a.saleId,
        kind: RefundKind.OVERPAYMENT_RETURN,
        payment_method_id: cash,
        reason: REASON,
        external_reference: 'KBZ0001234569',
      },
      randomUUID(),
    );
    expect(noAmount.status).toBe(400);
    expect(noAmount.body.errors[0]).toMatchObject({ field: 'amount' });
    expect(await rowsOf(a.saleId)).toBe(0);
  });
});
