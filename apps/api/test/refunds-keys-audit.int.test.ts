import { randomUUID } from 'node:crypto';

import { AuditSource, ErrorCode, RefundKind, requestLookupSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REFUND_CREATE } from '../src/modules/sales/index.js';
import { mmt } from './builders/report-scenario.js';
import { saleA } from './helpers/refund-sales.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds tasks 3.7, 3.9 and 3.12 — kind 2 and the Idempotency-Key at the HTTP edge, "Was it saved?"
// (P4.REQ.01) and the audit rows of POST /v1/refunds (P4.RFD.02 · P4-RULE-14 / 21 / 22 · API-IDEM-01 /
// 02 · API-AUD-01 · CG-IDEM-05). U Kyaw Zin (Admin) refunds at B3; Ma Hnin is another user. 05/Oct/2026.
const { branches, users } = FIXTURE_IDS;
const REASON = 'Customer unhappy with the shave';
const RETURN_REASON = 'Duplicate KBZPay transfer of Ma Su';

let s: SeededApp;
let api: WalkinHttp;
let cash: string;

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05', '15:15'));
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
}, 120_000);
afterAll(() => s.close());

const shaveBody = (saleId: string, line: string, amount = 3_000) => ({
  sale_id: saleId,
  kind: RefundKind.SALE_REFUND,
  payment_method_id: cash,
  reason: REASON,
  items: [{ sale_item_id: line, amount }],
});
const returnBody = (saleId: string, over: Record<string, unknown> = {}) => ({
  sale_id: saleId,
  kind: RefundKind.OVERPAYMENT_RETURN,
  payment_method_id: cash,
  reason: RETURN_REASON,
  external_reference: 'KBZ0001234569',
  amount: 10_000,
  ...over,
});
const counter = async (): Promise<number> =>
  (
    await s.prisma.receipt_counters.findFirst({
      where: { branch_id: branches.B3, kind: 2, receipt_year: 2026, receipt_month: 10 },
    })
  )?.last_seq ?? 0;
const appAudits = (entityId?: string) =>
  s.prisma.audit_events.count({
    where: {
      action: REFUND_CREATE,
      source: AuditSource.APP,
      ...(entityId === undefined ? {} : { entity_id: entityId }),
    },
  });

describe('A manual overpayment return (task 3.7)', () => {
  it('Scenario: A duplicate transfer returned in cash — 201, kind 2, no change flag, no items', async () => {
    const a = await saleA(s.prisma);
    const res = await api.post('E001', '/refunds', returnBody(a.saleId), randomUUID());
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      kind: RefundKind.OVERPAYMENT_RETURN,
      automatic_change: false,
      external_reference: 'KBZ0001234569',
      reason: RETURN_REASON,
      amount: 10_000,
      items: [],
    });
  });

  it('Scenario: The reference is always required — cash without one is 422, nothing written, no RF number', async () => {
    const a = await saleA(s.prisma);
    const before = [await counter(), await s.prisma.refunds.count()];
    for (const external_reference of [undefined, '', '   ']) {
      const res = await api.post(
        'E001',
        '/refunds',
        returnBody(a.saleId, { external_reference }),
        randomUUID(),
      );
      expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.REFERENCE_REQUIRED]);
    }
    expect([await counter(), await s.prisma.refunds.count()]).toStrictEqual(before);
  });

  it('Scenario: The limit answers with its context at the edge — 15,001 on a cash sale', async () => {
    const a = await saleA(s.prisma);
    const res = await api.post(
      'E001',
      '/refunds',
      returnBody(a.saleId, { amount: 15_001 }),
      randomUUID(),
    );
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      code: ErrorCode.REFUND_EXCEEDS_REMAINING,
      context: { sale_item_id: null, remaining_amount: 15_000 },
    });
  });
});

describe('A refund needs an Idempotency-Key (task 3.9)', () => {
  it('Scenario: Lost reply — the replay writes no row, no RF number and no audit row (kind 1 and kind 2)', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    for (const body of [shaveBody(a.saleId, line), returnBody(a.saleId, { amount: 1_000 })]) {
      const key = randomUUID();
      const first = await api.post('E001', '/refunds', body, key);
      const after = [
        await counter(),
        await s.prisma.refunds.count(),
        await appAudits(),
        await s.prisma.audit_events.count({ where: { entity_id: first.body.id } }),
      ];
      const again = await api.post('E001', '/refunds', body, key);
      expect([first.status, again.status]).toStrictEqual([201, 200]);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.id).toBe(first.body.id);
      expect([
        await counter(),
        await s.prisma.refunds.count(),
        await appAudits(),
        await s.prisma.audit_events.count({ where: { entity_id: first.body.id } }),
      ]).toStrictEqual(after);
    }
  });

  it('Scenario: Same key, another sale, kind or caller — 422 idempotency_mismatch', async () => {
    const a = await saleA(s.prisma);
    const other = await saleA(s.prisma);
    const key = randomUUID();
    expect((await api.post('E001', '/refunds', returnBody(a.saleId), key)).status).toBe(201);
    for (const body of [returnBody(other.saleId), shaveBody(a.saleId, a.items[1] ?? '', 10_000)]) {
      const res = await api.post('E001', '/refunds', body, key);
      expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.IDEMPOTENCY_MISMATCH]);
    }
  });

  it('Scenario: Five parallel taps — exactly one row; each answer is 201, 200 or 409 in progress', async () => {
    const a = await saleA(s.prisma);
    const key = randomUUID();
    const body = shaveBody(a.saleId, a.items[1] ?? '');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api.post('E001', '/refunds', body, key)),
    );
    for (const res of results) {
      if (res.status === 409) expect(res.body.code).toBe(ErrorCode.IDEMPOTENCY_IN_PROGRESS);
      else expect([200, 201]).toContain(res.status);
    }
    expect(results.filter((res) => res.status === 201)).toHaveLength(1);
    expect(await s.prisma.refunds.count({ where: { client_request_id: key } })).toBe(1);
    expect(await s.prisma.refunds.count({ where: { sale_id: a.saleId } })).toBe(1);
  });
});

describe('"Was it saved?" finds a refund by its key (task 3.9 · P4.REQ.01)', () => {
  it('Scenario: Found for the refunder, 404 for another user', async () => {
    const a = await saleA(s.prisma);
    const key = randomUUID();
    const made = await api.post('E001', '/refunds', shaveBody(a.saleId, a.items[1] ?? ''), key);
    const found = await api.get('E001', `/me/requests/${key}`);
    expect(found.status).toBe(200);
    expect(requestLookupSchema.parse(found.body)).toStrictEqual({
      client_request_id: key,
      resource_type: 'refund',
      id: made.body.id,
      sale_id: a.saleId,
      visit_id: null,
    });
    const other = await api.get('E002', `/me/requests/${key}`);
    expect([other.status, other.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    expect((await api.get('E001', `/me/requests/${randomUUID()}`)).status).toBe(404);
  });
});

describe('Every refund leaves an audit row (task 3.12 · P4-RULE-21)', () => {
  it('Scenario: The row — one refund.create with the reason, and one trigger row per inserted row', async () => {
    const a = await saleA(s.prisma);
    const res = await api.post(
      'E001',
      '/refunds',
      shaveBody(a.saleId, a.items[1] ?? ''),
      randomUUID(),
    );
    expect(res.status).toBe(201);
    const rows = await s.prisma.audit_events.findMany({
      where: { action: REFUND_CREATE, entity_id: res.body.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      source: AuditSource.APP,
      entity_type: 'refunds',
      branch_id: branches.B3,
      reason: REASON,
      actor_user_id: users.E001,
    });
    expect(rows[0]?.after_data).toMatchObject({
      refund_receipt_number: res.body.refund_receipt_number,
      kind: RefundKind.SALE_REFUND,
      business_date: '2026-10-05',
      sale_id: a.saleId,
      payment_method_id: cash,
      amount: 3_000,
    });
    const itemIds = (
      await s.prisma.refund_items.findMany({ where: { refund_id: res.body.id } })
    ).map((item) => item.id);
    expect(itemIds).toHaveLength(1);
    const triggers = await s.prisma.audit_events.findMany({
      where: { source: AuditSource.DB_TRIGGER, entity_id: { in: [res.body.id, ...itemIds] } },
      select: { entity_type: true },
    });
    expect(triggers.map((row) => row.entity_type).sort()).toStrictEqual([
      'refund_items',
      'refunds',
    ]);
  });

  it('Scenario: Refusal — no refund.create row and no trigger row for a refused request', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const known = (await s.prisma.audit_events.findMany({ select: { id: true } })).map(
      (row) => row.id,
    );
    const refused = await api.post(
      'E001',
      '/refunds',
      shaveBody(a.saleId, line, 9_000),
      randomUUID(),
    );
    expect(refused.status).toBe(422);
    const fresh = await s.prisma.audit_events.findMany({
      where: {
        id: { notIn: known },
        OR: [{ action: REFUND_CREATE }, { entity_type: { in: ['refunds', 'refund_items'] } }],
      },
    });
    expect(fresh).toHaveLength(0);
  });
});
