import {
  type Mmk,
  RefundKind,
  SaleItemLineType,
  refundListItemSchema,
  refundSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { finishedSale } from './builders/sales.js';
import { insertRefund } from './builders/refunds.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds tasks 2.3 – 2.4 — GET /v1/refunds and GET /v1/refunds/{id} (P4.RFD.01 / 03 · P4-RULE-20 ·
// API-PERM-03 · API-DATA-08 · CG-PERF-02): `sale.view` holders in their scope, the filters, the order,
// the cursor and the 404 outside the scope. 05/Oct/2026 at B3: Ko Aung's SA (Haircut, Shave, Hair wash,
// cash) refunded Shave 3,000 and Hair wash 2,000; a manual return of 10,000; a B1 refund of another sale.
const { branches, services, users } = FIXTURE_IDS;
const AUNG: FixturePerson = 'E004';
const ADMIN: FixturePerson = 'E001';
const HNIN: FixturePerson = 'E002';
const B3 = branches.B3;
const B1 = branches.B1;
const at = (time: string) => new Date(`2026-10-05T${time}:00+06:30`);
const mmk = (value: number): Mmk => BigInt(value) as Mmk;

let s: SeededApp;
let api: WalkinHttp;
let saleId: string;
let saleNumber: string;
let shaveRefundId: string;
let washRefundId: string;
let returnId: string;
let b1RefundId: string;
let bulkSaleId: string;

beforeAll(async () => {
  s = await seededApp(at('10:42'));
  api = walkinHttp(s);
  const cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;

  const a = await api.start(AUNG, [services.HAIRCUT, services.SHAVE, services.HAIR_WASH]);
  await api.complete(AUNG, a.id);
  await api.pay(AUNG, a.sale.id, { payment_method_id: cash, amount: a.sale.total_amount });
  const done = await api.finish(AUNG, a.sale.id, { expected_total_amount: a.sale.total_amount });
  saleId = done.id;
  saleNumber = done.receipt_number ?? '';
  const lineOf = (serviceId: string) => {
    const item = done.items.find((candidate) => candidate.service_id === serviceId);
    if (item === undefined) throw new Error(`no line for ${serviceId}`);
    return item.id;
  };

  shaveRefundId = await insertRefund(s.prisma, {
    saleId,
    branch: B3,
    kind: RefundKind.SALE_REFUND,
    amount: mmk(3_000),
    receipt: 'B3-RF-2026-OCT-00002',
    at: at('15:15'),
    items: [{ saleItemId: lineOf(services.SHAVE), quantity: 1, amount: mmk(3_000) }],
  });
  washRefundId = await insertRefund(s.prisma, {
    saleId,
    branch: B3,
    kind: RefundKind.SALE_REFUND,
    amount: mmk(2_000),
    receipt: 'B3-RF-2026-OCT-00003',
    at: at('16:00'),
    items: [{ saleItemId: lineOf(services.HAIR_WASH), quantity: 1, amount: mmk(2_000) }],
  });
  returnId = await insertRefund(s.prisma, {
    saleId,
    branch: B3,
    kind: RefundKind.OVERPAYMENT_RETURN,
    amount: mmk(10_000),
    receipt: 'B3-RF-2026-OCT-00004',
    at: at('16:30'),
    reason: 'Duplicate KBZPay transfer of Ma Su',
    reference: 'KBZ0001234569',
  });

  const b1 = await finishedSale(s.prisma, {
    branch: B1,
    receipt: 'B1-2026-OCT-00001',
    total: mmk(8_000),
    finishedAt: at('11:00'),
  });
  b1RefundId = await insertRefund(s.prisma, {
    saleId: b1.saleId,
    branch: B1,
    kind: RefundKind.SALE_REFUND,
    amount: mmk(1_000),
    receipt: 'B1-RF-2026-OCT-00001',
    at: at('15:30'),
  });

  // 26 refunds of one B3 sale, a minute apart, for the cursor.
  const bulk = await finishedSale(s.prisma, {
    branch: B3,
    receipt: 'B3-2026-OCT-00090',
    total: mmk(100_000),
    finishedAt: at('11:30'),
  });
  bulkSaleId = bulk.saleId;
  for (let n = 0; n < 26; n += 1) {
    await insertRefund(s.prisma, {
      saleId: bulkSaleId,
      branch: B3,
      kind: RefundKind.OVERPAYMENT_RETURN,
      amount: mmk(1_000),
      receipt: `B3-RF-2026-OCT-${String(100 + n).padStart(5, '0')}`,
      at: new Date(at('17:00').getTime() + n * 60_000),
      reference: `REF${n}`,
    });
  }
}, 180_000);
afterAll(() => s.close());

const list = (who: FixturePerson, query = '') => api.get(who, `/refunds${query}`);
const page = (body: unknown) =>
  body as { items: { id: string; refund_receipt_number: string }[]; next_cursor: string | null };
const numbers = (body: unknown) => page(body).items.map((item) => item.refund_receipt_number);

describe('GET /v1/refunds — the list (task 2.3)', () => {
  it('Scenario: U Kyaw Zin lists the sale — newest first, every item the contract shape', async () => {
    const res = await list(ADMIN, `?sale_id=${saleId}`);
    expect(res.status).toBe(200);
    const body = page(res.body);
    expect(numbers(body)).toStrictEqual([
      'B3-RF-2026-OCT-00004',
      'B3-RF-2026-OCT-00003',
      'B3-RF-2026-OCT-00002',
    ]);
    for (const item of body.items) refundListItemSchema.parse(item);
    expect(body.items[2]).toMatchObject({
      id: shaveRefundId,
      kind: 1,
      amount: 3_000,
      original_receipt_number: saleNumber,
      payment_method: { code: 'CASH' },
      refunded_by: { user_id: users.E001 },
      business_date: '2026-10-05',
      refunded_at: '2026-10-05T15:15:00+06:30',
      automatic_change: false,
    });
    expect(res.body).toMatchObject({ next_cursor: null, total: null });
  });

  it('Scenario: Scope — Ma Hnin (B3) sees B3 rows and none of the B1 refund; Ko Zaw sees B1', async () => {
    const hnin = numbers((await list(HNIN, '?limit=100')).body);
    expect(hnin).toContain('B3-RF-2026-OCT-00002');
    expect(hnin).not.toContain('B1-RF-2026-OCT-00001');
    expect(numbers((await list('E003')).body)).toStrictEqual(['B1-RF-2026-OCT-00001']);
    expect(numbers((await list(ADMIN, '?limit=100')).body)).toContain('B1-RF-2026-OCT-00001');
  });

  it('Scenario: A branch outside the scope is an empty page, not an error', async () => {
    const res = await list(HNIN, `?branch_id=${B1}`);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [], next_cursor: null, total: null });
  });

  it('Scenario: Filter by date and kind', async () => {
    const res = await list(ADMIN, `?sale_id=${saleId}&from=2026-10-05&to=2026-10-05&kind=1`);
    expect(numbers(res.body)).toStrictEqual(['B3-RF-2026-OCT-00003', 'B3-RF-2026-OCT-00002']);
    expect(numbers((await list(ADMIN, `?sale_id=${saleId}&kind=2`)).body)).toStrictEqual([
      'B3-RF-2026-OCT-00004',
    ]);
    expect(numbers((await list(ADMIN, `?sale_id=${saleId}&from=2026-10-06`)).body)).toStrictEqual(
      [],
    );
    expect(numbers((await list(ADMIN, `?sale_id=${saleId}&to=2026-10-04`)).body)).toStrictEqual([]);
  });

  it('Scenario: Filter by branch', async () => {
    expect(numbers((await list(ADMIN, `?branch_id=${B1}`)).body)).toStrictEqual([
      'B1-RF-2026-OCT-00001',
    ]);
  });

  it('Scenario: Search by number — exact, prefix, lower case, and the original receipt number', async () => {
    expect(numbers((await list(ADMIN, '?q=B3-RF-2026-OCT-00002')).body)).toStrictEqual([
      'B3-RF-2026-OCT-00002',
    ]);
    expect(numbers((await list(ADMIN, '?q=b3-rf-2026-oct-0000')).body)).toStrictEqual([
      'B3-RF-2026-OCT-00004',
      'B3-RF-2026-OCT-00003',
      'B3-RF-2026-OCT-00002',
    ]);
    expect(numbers((await list(ADMIN, `?q=${saleNumber}`)).body)).toStrictEqual([
      'B3-RF-2026-OCT-00004',
      'B3-RF-2026-OCT-00003',
      'B3-RF-2026-OCT-00002',
    ]);
    expect(numbers((await list(ADMIN, '?q=NOPE')).body)).toStrictEqual([]);
  });

  it('Scenario: Paging — 26 rows, limit 25, then the cursor; limit 101 is 400', async () => {
    const first = page((await list(ADMIN, `?sale_id=${bulkSaleId}&limit=25`)).body);
    expect(first.items).toHaveLength(25);
    expect(first.next_cursor).not.toBeNull();
    const second = page(
      (await list(ADMIN, `?sale_id=${bulkSaleId}&limit=25&cursor=${first.next_cursor}`)).body,
    );
    expect(second.items).toHaveLength(1);
    expect(second.next_cursor).toBeNull();
    const ids = [...first.items, ...second.items].map((item) => item.id);
    expect(new Set(ids).size).toBe(26);
    const refused = await list(ADMIN, '?limit=101');
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ code: 'validation', errors: [{ field: 'limit' }] });
    expect((await list(ADMIN, '?cursor=not-a-cursor')).status).toBe(400);
  });

  it('Scenario: The default page is 25 rows, so a read is never unbounded', async () => {
    expect(page((await list(ADMIN)).body).items.length).toBeLessThanOrEqual(25);
  });

  it('Scenario: No sale.view — Ko Aung (Barber, holds sale.create) is 403 forbidden for the list and the detail', async () => {
    const res = await list(AUNG);
    expect(res.status).toBe(403);
    // Another sale.* code does not open the list: it needs sale.view itself (P4.RFD.01, design D2).
    expect(res.body).toMatchObject({ code: 'forbidden', context: { required: 'sale.view' } });
    expect((await api.get(AUNG, `/refunds/${shaveRefundId}`)).status).toBe(403);
  });
});

describe('GET /v1/refunds/{id} — the detail (task 2.3)', () => {
  it('Scenario: The refund with its items, the original receipt number and the RF number', async () => {
    const res = await api.get(HNIN, `/refunds/${shaveRefundId}`);
    expect(res.status).toBe(200);
    const refund = refundSchema.parse(res.body);
    expect(refund).toMatchObject({
      id: shaveRefundId,
      sale_id: saleId,
      original_receipt_number: saleNumber,
      refund_receipt_number: 'B3-RF-2026-OCT-00002',
      kind: 1,
      amount: 3_000,
      reason: 'Customer unhappy with the shave',
      external_reference: null,
      automatic_change: false,
    });
    expect(refund.items).toHaveLength(1);
    expect(refund.items[0]).toMatchObject({
      line_type: SaleItemLineType.SERVICE,
      quantity: 1,
      amount: 3_000,
      performed_by: { display_name: expect.any(String) },
    });
  });

  it('Scenario: A kind 2 return has no items and keeps its reference', async () => {
    const refund = refundSchema.parse((await api.get(ADMIN, `/refunds/${returnId}`)).body);
    expect(refund).toMatchObject({
      kind: 2,
      items: [],
      external_reference: 'KBZ0001234569',
      automatic_change: false,
    });
  });

  it('Scenario: Outside the scope — Ma Hnin gets 404 for the B1 refund; Ko Zaw reads it', async () => {
    expect((await api.get(HNIN, `/refunds/${b1RefundId}`)).status).toBe(404);
    expect((await api.get('E003', `/refunds/${b1RefundId}`)).status).toBe(200);
    expect((await api.get(ADMIN, `/refunds/${washRefundId}`)).status).toBe(200);
  });

  it('Scenario: An unknown id and an id that is not a UUID are 404', async () => {
    expect((await api.get(ADMIN, '/refunds/0199a3f2-7c1e-7b3a-9d4e-0000000000ff')).status).toBe(
      404,
    );
    expect((await api.get(ADMIN, '/refunds/not-a-uuid')).status).toBe(404);
  });
});
