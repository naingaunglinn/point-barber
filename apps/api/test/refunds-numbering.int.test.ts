import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import { ErrorCode, RefundKind, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DayLock } from '../src/modules/cash-closing/index.js';
import { insertRefund } from './builders/refunds.js';
import { mmt, reportSale } from './builders/report-scenario.js';
import { nextReceipt, saleA } from './helpers/refund-sales.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';
import { FixedClock } from './helpers/test-app.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-refunds task 3.11 — receipt numbers and the races of POST /v1/refunds (D-PAY-06 · F-P4-04 ·
// API-IDEM-05 · API-IDEM-06 · P4-RULE-10 / 14 / 18 · CG-DB-06 / 07): the RF series without a gap, the month
// and the branch, two refunds for one line, a refund and a close of the same day. The B3 October series is
// used by the first describe only; B1 carries the month tests. U Kyaw Zin (Admin · company) refunds.
const { branches } = FIXTURE_IDS;
const REASON = 'Customer unhappy with the shave';

let s: SeededApp;
let api: WalkinHttp;
let cash: string;
const clock = new FixedClock(mmt('2026-10-05', '15:15'));

beforeAll(async () => {
  s = await seededApp(clock);
  api = walkinHttp(s);
  cash = (await s.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
}, 120_000);
afterAll(() => s.close());

const shave = (saleId: string, line: string, amount = 3_000, key = randomUUID()) =>
  api.post(
    'E001',
    '/refunds',
    {
      sale_id: saleId,
      kind: RefundKind.SALE_REFUND,
      payment_method_id: cash,
      reason: REASON,
      items: [{ sale_item_id: line, amount }],
    },
    key,
  );
const seqOf = (branch: string, year: number, month: number) =>
  s.prisma.receipt_counters
    .findFirst({ where: { branch_id: branch, kind: 2, receipt_year: year, receipt_month: month } })
    .then((row) => row?.last_seq ?? 0);
const setSeq = (branch: string, year: number, month: number, last_seq: number) =>
  s.prisma.receipt_counters.upsert({
    where: {
      branch_id_kind_receipt_year_receipt_month: {
        branch_id: branch,
        kind: 2,
        receipt_year: year,
        receipt_month: month,
      },
    },
    create: { branch_id: branch, kind: 2, receipt_year: year, receipt_month: month, last_seq },
    update: { last_seq },
  });
/** A B1 sale finished on `day`: Haircut 8,000 + Shave 3,000, Cash. */
const saleB1 = (day: string) =>
  reportSale(s.prisma, {
    receipt: nextReceipt('B1'),
    branch: branches.B1,
    at: mmt(day, '10:42'),
    visit: { performer: 'E003', startedAt: mmt(day, '10:20') },
    lines: [
      { service: 'HAIRCUT', name: 'Haircut', price: 8_000, by: 'E003' },
      { service: 'SHAVE', name: 'Shave', price: 3_000, by: 'E003' },
    ],
    payments: [{ method: 'CASH', amount: 11_000, by: 'E003' }],
  });

describe('The B3 series continues the change refunds, without a gap', () => {
  it('Scenario: Continues the series, a refusal takes none — 00002, 00003, then 00004 after a 422', async () => {
    const first = await saleA(s.prisma);
    // The automatic change refund of a FINISH is the builder: number 00001, counter 1.
    await insertRefund(s.prisma, {
      saleId: first.saleId,
      branch: branches.B3,
      kind: RefundKind.SALE_REFUND,
      amount: moneyFromWire(2_000),
      receipt: 'B3-RF-2026-OCT-00001',
      reason: 'Change returned at FINISH',
    });
    await setSeq(branches.B3, 2026, 10, 1);
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const one = await shave(a.saleId, line, 1_000);
    const two = await shave(a.saleId, line, 1_000);
    expect([one.body.refund_receipt_number, two.body.refund_receipt_number]).toStrictEqual([
      'B3-RF-2026-OCT-00002',
      'B3-RF-2026-OCT-00003',
    ]);
    expect(await seqOf(branches.B3, 2026, 10)).toBe(3);
    const refused = await shave(a.saleId, line, 9_000);
    expect([refused.status, refused.body.code]).toStrictEqual([
      422,
      ErrorCode.REFUND_EXCEEDS_REMAINING,
    ]);
    expect(await seqOf(branches.B3, 2026, 10)).toBe(3);
    const next = await shave(a.saleId, line, 1_000);
    expect(next.body.refund_receipt_number).toBe('B3-RF-2026-OCT-00004');
    expect(await seqOf(branches.B3, 2026, 10)).toBe(4);
  });
});

describe('The month restarts and another branch has its own series', () => {
  it('Scenario: September holds 2, a refund on 01/Oct is OCT-00001 and one on 01/Nov is NOV-00001; B3 is untouched', async () => {
    const b3Before = await seqOf(branches.B3, 2026, 10);
    const sale = await saleB1('2026-09-28');
    const line = sale.items[1] ?? '';
    await setSeq(branches.B1, 2026, 9, 2);
    try {
      // A session does not live across the clock jumps, so each jump is followed by a new sign-in.
      clock.set(new Date('2026-10-01T10:00:00+06:30'));
      api = walkinHttp(s);
      const october = await shave(sale.saleId, line, 1_000);
      clock.set(new Date('2026-11-01T00:00:00+06:30'));
      api = walkinHttp(s);
      const november = await shave(sale.saleId, line, 1_000);
      expect([october.status, november.status]).toStrictEqual([201, 201]);
      expect([
        october.body.refund_receipt_number,
        november.body.refund_receipt_number,
      ]).toStrictEqual(['B1-RF-2026-OCT-00001', 'B1-RF-2026-NOV-00001']);
    } finally {
      clock.set(mmt('2026-10-05', '15:15'));
      api = walkinHttp(s);
    }
    expect(await seqOf(branches.B1, 2026, 9)).toBe(2);
    expect(await seqOf(branches.B3, 2026, 10)).toBe(b3Before);
  });
});

describe('Parallel writers follow the one lock order', () => {
  it('Scenario: Two refunds race for one line — one 201, one 422 with remaining_amount 1,000', async () => {
    const a = await saleA(s.prisma);
    const line = a.items[1] ?? '';
    const [x, y] = await Promise.all([shave(a.saleId, line, 2_000), shave(a.saleId, line, 2_000)]);
    expect([x.status, y.status].sort()).toStrictEqual([201, 422]);
    const loser = x.status === 422 ? x : y;
    expect(loser.body).toMatchObject({
      code: ErrorCode.REFUND_EXCEEDS_REMAINING,
      context: { sale_item_id: line, remaining_amount: 1_000 },
    });
    expect(await s.prisma.refunds.count({ where: { sale_id: a.saleId } })).toBe(1);
  });

  it('Scenario: 50 refunds of different sales of one branch together — every one 201 (a 40P01 would be a 500), distinct numbers', async () => {
    const sales = [];
    for (let i = 0; i < 50; i += 1) sales.push(await saleA(s.prisma));
    const results = await Promise.all(
      sales.map((sale) => shave(sale.saleId, sale.items[1] ?? '', 1_000)),
    );
    expect(results.map((res) => res.status).filter((status) => status !== 201)).toStrictEqual([]);
    const numbers = results.map((res) => res.body.refund_receipt_number as string);
    expect(new Set(numbers).size).toBe(50);
  }, 120_000);

  it('Scenario: A close waits for a refund — the exclusive day lock holds the refund back until it ends', async () => {
    const a = await saleA(s.prisma);
    const runner = s.app.get(TransactionRunner);
    const dayLock = s.app.get(DayLock);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // The builder of row 44's close: the exclusive lock of the branch-day, held until released.
    const closer = runner.run(async (tx) => {
      await dayLock.lockExclusive(tx, branches.B3, '2026-10-05');
      locked();
      await held;
    });
    await lockTaken;
    let done = false;
    const refund = shave(a.saleId, a.items[1] ?? '').then((res) => {
      done = true;
      return res;
    });
    await sleep(1_500);
    expect(done).toBe(false);
    release();
    await closer;
    expect((await refund).status).toBe(201);
  }, 60_000);
});
