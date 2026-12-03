import { randomUUID } from 'node:crypto';

import {
  DailyClosingStatus,
  ErrorCode,
  PaymentMethodKind,
  PaymentMethodStatus,
  RefundKind,
  refundSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REFUND_CREATE } from '../src/modules/sales/index.js';
import { mmt } from './builders/report-scenario.js';
import { saleA, saleB } from './helpers/refund-sales.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds tasks 3.3, 3.5 and the key and audit rows of 3.9 / 3.12 — POST /v1/refunds, kind 1 (P4.RFD.02 ·
// P4-RULE-09 / 14 / 22 · D-PAY-02 · D-FIN-06 · API-IDEM-01): the method, the reference, the reason, the day
// lock and the date, the Idempotency-Key and the audit row. U Kyaw Zin (Admin · company) refunds at B3; the
// clock starts at 05/Oct/2026 3:15 PM. The closed-day scenarios come last: they close B3.
const { branches, users } = FIXTURE_IDS;
const REASON = 'Customer unhappy with the shave';
const KBZ = 'KBZ0001234570';

let s: SeededApp;
let api: WalkinHttp;
let cash: string;
let kbzpay: string;
const clock = new FixedClock(mmt('2026-10-05', '15:15'));

beforeAll(async () => {
  s = await seededApp(clock);
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  kbzpay = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'KBZPAY' } })).id;
}, 120_000);
afterAll(() => s.close());

/** Kind 1 refund of 3,000 on the Shave line of the sale; `over` replaces members of the body. */
const shave = (
  saleId: string,
  shaveLine: string,
  over: Record<string, unknown> = {},
  key?: string,
) =>
  api.post(
    'E001',
    '/refunds',
    {
      sale_id: saleId,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      reason: REASON,
      items: [{ sale_item_id: shaveLine, amount: 3_000 }],
      ...over,
    },
    key ?? randomUUID(),
  );
const counter = async (): Promise<number> =>
  (
    await s.prisma.receipt_counters.findUnique({
      where: {
        branch_id_kind_receipt_year_receipt_month: {
          branch_id: branches.B3,
          kind: 2,
          receipt_year: 2026,
          receipt_month: 10,
        },
      },
    })
  )?.last_seq ?? 0;
const refundCount = () => s.prisma.refunds.count();
const method = (code: string, over: object) =>
  s.prisma.payment_methods
    .findFirstOrThrow({ select: { company_id: true } })
    .then(({ company_id }) =>
      s.prisma.payment_methods.create({
        data: {
          id: randomUUID(),
          company_id,
          code,
          name_mm: code,
          kind: PaymentMethodKind.MOBILE_WALLET,
          sort_order: 9,
          ...over,
        },
      }),
    );

describe('Any ACTIVE method pays a refund back (task 3.5)', () => {
  it('Scenario: A KBZPay sale refunded in cash — 201 and the method is CASH', async () => {
    const b = await saleB(s.prisma);
    const res = await shave(b.saleId, b.items[1] ?? '');
    expect(res.status).toBe(201);
    expect(refundSchema.parse(res.body).payment_method.code).toBe('CASH');
  });

  it('Scenario: A switched-off and an archived method — 422 method_inactive, no row, no RF number', async () => {
    const a = await saleA(s.prisma);
    const off = await method('WAVE', { status: PaymentMethodStatus.INACTIVE });
    const old = await method('OLD_WAVE', { archived_at: new Date('2026-10-05T09:00:00+06:30') });
    const before = [await counter(), await refundCount()];
    for (const id of [off.id, old.id]) {
      const res = await shave(a.saleId, a.items[1] ?? '', { payment_method_id: id });
      expect(res.status).toBe(422);
      expect(res.body).toMatchObject({ code: ErrorCode.METHOD_INACTIVE });
    }
    expect([await counter(), await refundCount()]).toStrictEqual(before);
  });
});

describe('A reference method needs a reference in its format (task 3.5)', () => {
  it('Scenario: KBZPay with a valid reference — 201 with that reference', async () => {
    const b = await saleB(s.prisma);
    const res = await shave(b.saleId, b.items[1] ?? '', {
      payment_method_id: kbzpay,
      external_reference: KBZ,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ external_reference: KBZ });
  });

  it('Scenario: Missing and malformed — 422 reference_required, then 422 reference_format', async () => {
    const b = await saleB(s.prisma);
    const line = b.items[1] ?? '';
    const missing = await shave(b.saleId, line, { payment_method_id: kbzpay });
    expect([missing.status, missing.body.code]).toStrictEqual([422, ErrorCode.REFERENCE_REQUIRED]);
    const blank = await shave(b.saleId, line, {
      payment_method_id: kbzpay,
      external_reference: '  ',
    });
    expect(blank.body).toMatchObject({ code: ErrorCode.REFERENCE_REQUIRED });
    const short = await shave(b.saleId, line, {
      payment_method_id: kbzpay,
      external_reference: 'KBZ123',
    });
    expect([short.status, short.body.code]).toStrictEqual([422, ErrorCode.REFERENCE_FORMAT]);
  });

  it('Scenario: Myanmar digits are read as 0-9 and the value is trimmed', async () => {
    const b = await saleB(s.prisma);
    const res = await shave(b.saleId, b.items[1] ?? '', {
      payment_method_id: kbzpay,
      external_reference: ' KBZ၀၀၀၁၂၃၄၅၇၀ ',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ external_reference: KBZ });
  });

  it('Scenario: The same reference twice — both 201 (refund references are not unique)', async () => {
    const b = await saleB(s.prisma);
    const line = b.items[0] ?? '';
    const body = { payment_method_id: kbzpay, external_reference: KBZ };
    const first = await shave(b.saleId, line, {
      ...body,
      items: [{ sale_item_id: line, amount: 1_000 }],
    });
    const second = await shave(b.saleId, line, {
      ...body,
      items: [{ sale_item_id: line, amount: 1_000 }],
    });
    expect([first.status, second.status]).toStrictEqual([201, 201]);
  });

  it('Scenario: A cash refund keeps a reference; a blank one is null; 100 characters pass, 101 are 400', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const kept = await shave(a.saleId, line, {
      external_reference: 'Transfer slip 7',
      items: [{ sale_item_id: line, amount: 500 }],
    });
    expect(kept.body).toMatchObject({ external_reference: 'Transfer slip 7' });
    const blank = await shave(a.saleId, line, {
      external_reference: '   ',
      items: [{ sale_item_id: line, amount: 500 }],
    });
    expect(blank.status).toBe(201);
    expect(blank.body).toMatchObject({ external_reference: null });
    const long = await shave(a.saleId, line, {
      external_reference: 'R'.repeat(100),
      items: [{ sale_item_id: line, amount: 500 }],
    });
    expect(long.status).toBe(201);
    const tooLong = await shave(a.saleId, line, {
      external_reference: 'R'.repeat(101),
      items: [{ sale_item_id: line, amount: 500 }],
    });
    expect(tooLong.status).toBe(400);
    expect(tooLong.body).toMatchObject({ code: ErrorCode.VALIDATION });
  });
});

describe('A refund needs a reason (task 3.5)', () => {
  it('Scenario: Blank and spaces — 400 reason_required, nothing written', async () => {
    const a = await saleA(s.prisma);
    const before = [await counter(), await refundCount()];
    for (const reason of ['', '   ']) {
      const res = await shave(a.saleId, a.items[1] ?? '', { reason });
      expect([res.status, res.body.code]).toStrictEqual([400, ErrorCode.REASON_REQUIRED]);
    }
    expect([await counter(), await refundCount()]).toStrictEqual(before);
  });

  it('Scenario: The limits — 1,000 characters pass, 1,001 are 400 validation', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const fits = await shave(a.saleId, line, {
      reason: 'r'.repeat(1_000),
      items: [{ sale_item_id: line, amount: 500 }],
    });
    expect(fits.status).toBe(201);
    const over = await shave(a.saleId, line, {
      reason: 'r'.repeat(1_001),
      items: [{ sale_item_id: line, amount: 500 }],
    });
    expect([over.status, over.body.code]).toStrictEqual([400, ErrorCode.VALIDATION]);
  });
});

describe('The Idempotency-Key and the audit row (tasks 3.9 and 3.12, the first cases)', () => {
  it('Scenario: Lost reply — 201 then 200 with Idempotent-Replayed, one row, one audit row', async () => {
    const a = await saleA(s.prisma);
    const key = randomUUID();
    const first = await shave(a.saleId, a.items[1] ?? '', {}, key);
    const again = await shave(a.saleId, a.items[1] ?? '', {}, key);
    expect([first.status, again.status]).toStrictEqual([201, 200]);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body).toMatchObject({
      id: first.body.id,
      refund_receipt_number: first.body.refund_receipt_number,
    });
    expect(await s.prisma.refunds.count({ where: { sale_id: a.saleId } })).toBe(1);
    expect(
      await s.prisma.audit_events.count({
        where: { action: REFUND_CREATE, entity_id: first.body.id },
      }),
    ).toBe(1);
  });

  it('Scenario: No key — 400 idempotency_key_required; the same key for another amount — 422 mismatch', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const none = await api.post('E001', '/refunds', {
      sale_id: a.saleId,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      reason: REASON,
      items: [{ sale_item_id: line, amount: 3_000 }],
    });
    expect([none.status, none.body.code]).toStrictEqual([400, ErrorCode.IDEMPOTENCY_KEY_REQUIRED]);
    const key = randomUUID();
    expect((await shave(a.saleId, line, {}, key)).status).toBe(201);
    const other = await shave(
      a.saleId,
      line,
      { items: [{ sale_item_id: line, amount: 2_000 }] },
      key,
    );
    expect([other.status, other.body.code]).toStrictEqual([422, ErrorCode.IDEMPOTENCY_MISMATCH]);
  });

  it('Scenario: The audit row — branch, reason and amount; a refusal writes none', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const res = await shave(a.saleId, line);
    const rows = await s.prisma.audit_events.findMany({
      where: { action: REFUND_CREATE, entity_id: res.body.id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entity_type: 'refunds',
      branch_id: branches.B3,
      reason: REASON,
      actor_user_id: users.E001,
    });
    expect(rows[0]?.after_data).toMatchObject({
      refund_receipt_number: res.body.refund_receipt_number,
      kind: RefundKind.SALE_REFUND,
      sale_id: a.saleId,
      payment_method_id: cash,
      amount: 3_000,
    });
    const before = await s.prisma.audit_events.count({ where: { action: REFUND_CREATE } });
    const refused = await shave(a.saleId, line, { items: [{ sale_item_id: line, amount: 9_000 }] });
    expect(refused.status).toBe(422);
    expect(await s.prisma.audit_events.count({ where: { action: REFUND_CREATE } })).toBe(before);
  });
});

describe('A refund is dated today and refused on a closed day (task 3.3) — last, it closes B3', () => {
  const close = (date: string, closedAt = '2026-10-05T21:05:00+06:30') =>
    s.prisma.daily_closings.create({
      data: {
        id: randomUUID(),
        branch_id: branches.B3,
        business_date: new Date(`${date}T00:00:00Z`),
        status: DailyClosingStatus.CLOSED,
        counted_cash_amount: 0n,
        closed_at: new Date(closedAt),
        closed_by_user_id: users.E002,
      },
    });

  it('Scenario: A sale of a closed earlier day — 201 dated today; midnight moves the date', async () => {
    const old = await saleA(s.prisma, mmt('2026-09-28', '10:42'), 'B3-2026-SEP-00501');
    await close('2026-09-30', '2026-09-30T21:05:00+06:30');
    const line = old.items[1] ?? '';
    const today = await shave(old.saleId, line, { items: [{ sale_item_id: line, amount: 500 }] });
    expect(today.status).toBe(201);
    expect(today.body).toMatchObject({ business_date: '2026-10-05' });

    // A session does not live across the clock jumps, so each jump is followed by a new sign-in.
    try {
      clock.set(new Date('2026-10-05T23:59:59+06:30'));
      api = walkinHttp(s);
      const late = await shave(old.saleId, line, { items: [{ sale_item_id: line, amount: 500 }] });
      clock.set(new Date('2026-10-06T00:00:00+06:30'));
      api = walkinHttp(s);
      const next = await shave(old.saleId, line, { items: [{ sale_item_id: line, amount: 500 }] });
      expect([late.body.business_date, next.body.business_date]).toStrictEqual([
        '2026-10-05',
        '2026-10-06',
      ]);
    } finally {
      clock.set(mmt('2026-10-05', '21:30'));
      api = walkinHttp(s);
    }
  });

  it('Scenario: Today is closed — 422 day_closed with the closer, no row and no RF number; reopened — 201', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    await close('2026-10-05');
    const before = [await counter(), await refundCount()];
    const res = await shave(a.saleId, line);
    expect([res.status, res.body.code]).toStrictEqual([422, ErrorCode.DAY_CLOSED]);
    expect(res.body.context).toMatchObject({
      branch_id: branches.B3,
      business_date: '2026-10-05',
      correction_path: 'reopen',
      closed_by: { user_id: users.E002 },
    });
    expect([await counter(), await refundCount()]).toStrictEqual(before);

    // hard-delete: CG-TEST-09 — the reopen of row 44 is a builder here: the closing row is removed
    await s.prisma.daily_closings.deleteMany({ where: { branch_id: branches.B3 } });
    expect((await shave(a.saleId, line)).status).toBe(201);
  });

  it('Scenario: A kind 2 return takes no item rows — 201 and none stored', async () => {
    const a = await saleA(s.prisma);
    const res = await api.post(
      'E001',
      '/refunds',
      {
        sale_id: a.saleId,
        kind: RefundKind.OVERPAYMENT_RETURN,
        payment_method_id: cash,
        reason: REASON,
        external_reference: KBZ,
        amount: 1_000,
      },
      randomUUID(),
    );
    expect(res.status).toBe(201);
    expect(await s.prisma.refund_items.count({ where: { refund_id: res.body.id } })).toBe(0);
  });
});
