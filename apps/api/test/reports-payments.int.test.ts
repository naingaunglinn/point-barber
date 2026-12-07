import { randomUUID } from 'node:crypto';

import { RefundKind, SaleAdjustmentType, type Mmk } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildClosedDay } from './builders/cash-closing.js';
import { insertRefund } from './builders/refunds.js';
import { type Scenario, mmt, seedSalesScenario } from './builders/report-scenario.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-sales tasks 5.1 and 5.2 (tests first — money and date rules) — spec "Report ③ shows collected money by
// effective method and collector" and "Report ③ flags KBZPay verified after the day was closed" (P8.RPT.04 ·
// P8-RULE-15 ③ · D-PAY-01 / 02 · D-VIS-06 · P4-RULE-15 · owner E3 · P7-RULE-08 · readings 8, 9). Monday 05/Oct/2026 6:00 PM
// MMT; the scenario rows S1 – S6 of design.md; U Kyaw Zin is Admin, Ma Hnin Manager (B3), Ko Aung (E004) and Ko Min
// (E005) Barbers at B3.
const { B1, B3 } = FIXTURE_IDS.branches;
const { employees, users } = FIXTURE_IDS;
const KO_AUNG = employees.E004;
const KO_MIN = employees.E005;
const MA_HNIN = employees.E002;
const now = new Date('2026-10-05T18:00:00+06:30');

interface Cell {
  id: string;
  name_mm: string;
  name_en: string | null;
}
interface Table {
  key: string;
  columns: { key: string; type: string; label_key: string }[];
  rows: Record<string, unknown>[];
  totals: Record<string, unknown> | null;
  next_cursor: string | null;
  total_rows: number | null;
}
interface Result {
  report_key: string;
  period: { from: string; to: string };
  scope: { level: string; branch_ids: string[] };
  filters: Record<string, unknown>;
  summary: {
    key: string;
    value: number | null;
    unit: string;
    comparison: { previous_value: number | null; change_percent: number | null } | null;
  }[];
  breakdowns: Table[];
  detail: Table | null;
}

const metric = (res: Result, key: string): number | null | undefined =>
  res.summary.find((item) => item.key === key)?.value;
const breakdown = (res: Result, key: string): Table => {
  const found = res.breakdowns.find((item) => item.key === key);
  if (found === undefined) throw new Error(`no breakdown ${key}`);
  return found;
};
const nameOf = (cell: unknown): string | null => (cell as Cell | null)?.name_en ?? null;
const amountsBy = (table: Table, key: string): Record<string, unknown> =>
  Object.fromEntries(table.rows.map((row) => [nameOf(row[key]), row.amount]));

const callAs = (app: SeededApp) => async (person: FixturePerson, query: string) => {
  const { cookie } = await app.signIn(person);
  return app.http.get(`/api/v1/reports/payments${query}`).set('Cookie', cookie);
};

let t: SeededApp;
let sc: Scenario;
let call: ReturnType<typeof callAs>;
const DAY = '?from=2026-10-05&to=2026-10-05';

beforeAll(async () => {
  t = await seededApp(now);
  sc = await seedSalesScenario(t.prisma);
  call = callAs(t);
}, 60_000);
afterAll(() => t.close());

describe('add-reports-sales · reports-dashboards · Report ③ shows collected money by effective method and collector', () => {
  it('Scenario: B3 on 05/Oct — 47,000 collected: cash 26,000, non-cash 21,000, 15,000 verified, 6,000 not, 1 collected by another barber', async () => {
    const res = await call('E002', DAY);
    expect(res.status).toBe(200);
    const body = res.body as Result;
    expect(body.report_key).toBe('payments');
    expect(body.scope).toStrictEqual({ level: 'branches', branch_ids: [B3] });
    expect(Object.fromEntries(body.summary.map((item) => [item.key, item.value]))).toStrictEqual({
      collected_amount: 47_000,
      cash_amount: 26_000,
      noncash_amount: 21_000,
      verified_amount: 15_000,
      verified_count: 1,
      unverified_amount: 6_000,
      unverified_count: 1,
      verified_after_close_count: 0,
      overpayment_returns_amount: 0,
      collected_by_other_count: 1,
    });
    expect(body.summary.map((item) => item.unit)).toStrictEqual([
      'money',
      'money',
      'money',
      'money',
      'count',
      'money',
      'count',
      'count',
      'money',
      'count',
    ]);
  });

  it('Scenario: by method and by collector — Cash 26,000, KBZPay 21,000; Ko Aung 15,000, Ko Min 20,000, Ma Hnin 12,000', async () => {
    const body = (await call('E002', DAY)).body as Result;
    expect(amountsBy(breakdown(body, 'by_method'), 'method')).toStrictEqual({
      Cash: 26_000,
      KBZPay: 21_000,
    });
    const methods = breakdown(body, 'by_method').rows;
    expect(methods.find((row) => nameOf(row.method) === 'Cash')?.payments_count).toBe(3);
    expect(amountsBy(breakdown(body, 'by_collector'), 'collector')).toStrictEqual({
      'Ko Aung': 15_000,
      'Ko Min': 20_000,
      'Ma Hnin': 12_000,
    });
  });

  it('OPEN and CANCELLED sales, the voided and the other branch add nothing; the company also reads S6 (6,000)', async () => {
    expect(sc.o1.payments).toStrictEqual([]);
    const admin = (await call('E001', DAY)).body as Result;
    expect(admin.scope.level).toBe('company');
    expect(metric(admin, 'collected_amount')).toBe(53_000);
    const day = (await call('E002', '?from=2026-10-04&to=2026-10-04')).body as Result;
    expect(metric(day, 'collected_amount')).toBe(8_000);
  });

  it('Scenario: Verified filter — verified=false&detail=payments holds S3’s KBZPay KBZ0001234568 only', async () => {
    const res = await call('E002', `${DAY}&verified=false&detail=payments`);
    const body = res.body as Result;
    expect(body.detail?.key).toBe('payments');
    expect(body.detail?.rows).toHaveLength(1);
    expect(body.detail?.rows[0]).toMatchObject({
      reference: 'KBZ0001234568',
      amount: 6_000,
      verified_at: null,
      after_close: false,
    });
    expect(metric(body, 'collected_amount')).toBe(6_000);
    expect(metric(body, 'unverified_count')).toBe(1);
    expect(body.filters).toStrictEqual({ verified: false });
    const verified = (await call('E002', `${DAY}&verified=true`)).body as Result;
    expect(metric(verified, 'collected_amount')).toBe(15_000);
  });

  it('the payments detail: five rows newest first, effective method, collector, performer, verifier; no customer member', async () => {
    const res = await call('E001', `${DAY}&branch_id=${B3}&detail=payments`);
    const detail = (res.body as Result).detail;
    expect(detail?.total_rows).toBe(5);
    expect(detail?.columns.map((column) => column.key)).toStrictEqual([
      'receipt_number',
      'received_at',
      'effective_method',
      'amount',
      'reference',
      'collected_by',
      'performer',
      'verified_at',
      'verified_by',
      'after_close',
    ]);
    const rows = detail?.rows ?? [];
    expect(rows[0]).toMatchObject({ receipt_number: 'B3-2026-OCT-00005', amount: 12_000 });
    expect(nameOf(rows[0]?.collected_by)).toBe('Ma Hnin');
    expect(rows[0]?.performer).toBeNull(); // S5 is product-only
    const s2 = rows.find((row) => row.reference === 'KBZ0001234567');
    expect(s2).toMatchObject({ receipt_number: 'B3-2026-OCT-00002', amount: 15_000 });
    expect(nameOf(s2?.effective_method)).toBe('KBZPay');
    expect(nameOf(s2?.performer)).toBe('Ko Aung');
    expect(nameOf(s2?.verified_by)).toBe('Ma Hnin');
    const s4 = rows.find((row) => row.receipt_number === 'B3-2026-OCT-00003');
    expect([nameOf(s4?.collected_by), nameOf(s4?.performer)]).toStrictEqual(['Ko Min', 'Ko Aung']);
    expect(detail?.totals).toStrictEqual({ amount: 47_000 });
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('+95977123456');
    expect(text).not.toContain('Ma Su');
  });

  it('paging and sorts: -amount, amount and received_at keep the keyset; an unknown sort is 400', async () => {
    const first = (await call('E002', `${DAY}&detail=payments&sort=-amount&limit=2`))
      .body as Result;
    expect(first.detail?.rows.map((row) => row.amount)).toStrictEqual([15_000, 12_000]);
    expect(first.detail?.next_cursor).not.toBeNull();
    const second = (
      await call(
        'E002',
        `${DAY}&detail=payments&sort=-amount&limit=2&cursor=${first.detail?.next_cursor ?? ''}`,
      )
    ).body as Result;
    expect(second.detail?.rows.map((row) => row.amount)).toStrictEqual([9_000, 6_000]);
    const asc = (await call('E002', `${DAY}&detail=payments&sort=received_at`)).body as Result;
    expect(asc.detail?.rows[0]).toMatchObject({ receipt_number: 'B3-2026-OCT-00002' });
    const bad = await call('E002', `${DAY}&detail=payments&sort=-reference`);
    expect([bad.status, bad.body.code]).toStrictEqual([400, 'validation']);
  });

  it('method and collector filters narrow every member: Cash 26,000; Ko Min 20,000', async () => {
    const cash = await t.prisma.payment_methods.findFirstOrThrow({
      where: { code: 'CASH' },
      select: { id: true },
    });
    const byCash = (await call('E002', `${DAY}&payment_method_id=${cash.id}`)).body as Result;
    expect(metric(byCash, 'collected_amount')).toBe(26_000);
    expect(metric(byCash, 'noncash_amount')).toBe(0);
    expect(breakdown(byCash, 'by_method').rows).toHaveLength(1);
    const byMin = (await call('E002', `${DAY}&collected_by_employee_id=${KO_MIN}`)).body as Result;
    expect(metric(byMin, 'collected_amount')).toBe(20_000);
    expect(metric(byMin, 'collected_by_other_count')).toBe(1);
    expect(amountsBy(breakdown(byMin, 'by_collector'), 'collector')).toStrictEqual({
      'Ko Min': 20_000,
    });
  });

  it('Scenario: compare — 47,000 against 8,000 on 04/Oct is 487.5 %', async () => {
    const body = (await call('E002', `${DAY}&compare=true`)).body as Result;
    expect(body.summary.find((item) => item.key === 'collected_amount')?.comparison).toMatchObject({
      previous_value: 8_000,
      change_percent: 487.5,
    });
  });

  it('a Barber has no report (403 forbidden); Ma Hnin asking for B1 is 403 out_of_scope', async () => {
    const barber = await call('E004', DAY);
    expect([barber.status, barber.body.code]).toStrictEqual([403, 'forbidden']);
    expect(barber.body.context).toMatchObject({ required: 'report_payments.view' });
    const other = await call('E002', `${DAY}&branch_id=${B1}`);
    expect([other.status, other.body.code]).toStrictEqual([403, 'out_of_scope']);
  });

  it('runs a fixed number of statements, with and without a detail page and compare', async () => {
    const run = async (person: 'E001' | 'E002', query: string) => {
      const { cookie } = await t.signIn(person);
      const sent = await statementsOf(() =>
        t.http.get(`/api/v1/reports/payments${query}`).set('Cookie', cookie),
      );
      return sent.filter((sql) => /FROM sales|FROM payments|FROM refunds/.test(sql)).length;
    };
    const day = await run('E002', `${DAY}&detail=payments&limit=1&compare=true`);
    const month = await run('E001', '?from=2026-10-01&to=2026-10-05&detail=payments&compare=true');
    const empty = await run('E002', '?from=2026-01-01&to=2026-01-02&detail=payments&compare=true');
    expect(month).toBe(day);
    expect(empty).toBe(day);
    expect(await run('E002', `${DAY}&compare=true`)).toBe(day - 3);
  });
});

// A PAYMENT_METHOD adjustment and the overpayment return write rows that change later figures: own app.
describe('add-reports-sales · reports-dashboards · Report ③ follows the effective method and counts overpayment returns', () => {
  let a: SeededApp;
  let s: Scenario;
  let get: ReturnType<typeof callAs>;

  beforeAll(async () => {
    a = await seededApp(now);
    s = await seedSalesScenario(a.prisma);
    get = callAs(a);
  }, 60_000);
  afterAll(() => a.close());

  it('Scenario: A PAYMENT_METHOD adjustment moves the money — S3’s KBZPay 6,000 becomes Cash: cash 32,000, non-cash 15,000, unverified 0', async () => {
    const cash = await a.prisma.payment_methods.findFirstOrThrow({
      where: { code: 'CASH' },
      select: { id: true },
    });
    await a.prisma.sale_adjustments.create({
      data: {
        id: randomUUID(),
        sale_id: s.s3.saleId,
        adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
        payment_id: s.s3.payments[1] ?? '',
        new_payment_method_id: cash.id,
        reason: 'Paid in cash after all',
        adjusted_by_user_id: users.E001,
        adjusted_at: mmt('2026-10-05', '17:00'),
      },
    });
    const body = (await get('E002', DAY)).body as Result;
    expect(metric(body, 'cash_amount')).toBe(32_000);
    expect(metric(body, 'noncash_amount')).toBe(15_000);
    expect(metric(body, 'unverified_count')).toBe(0);
    expect(metric(body, 'collected_amount')).toBe(47_000);
    const detail = (await get('E002', `${DAY}&detail=payments`)).body as Result;
    const moved = detail.detail?.rows.find((row) => row.reference === 'KBZ0001234568');
    expect(nameOf(moved?.effective_method)).toBe('Cash');
  });

  it('a COLLECTED_BY adjustment moves the payment to the new collector', async () => {
    await a.prisma.sale_adjustments.create({
      data: {
        id: randomUUID(),
        sale_id: s.s5.saleId,
        adjustment_type: SaleAdjustmentType.COLLECTED_BY,
        payment_id: s.s5.payments[0] ?? '',
        new_employee_id: KO_AUNG,
        reason: 'Ko Aung took the money',
        adjusted_by_user_id: users.E001,
        adjusted_at: mmt('2026-10-05', '17:10'),
      },
    });
    const body = (await get('E002', DAY)).body as Result;
    expect(amountsBy(breakdown(body, 'by_collector'), 'collector')).toStrictEqual({
      'Ko Aung': 27_000,
      'Ko Min': 20_000,
    });
    expect(MA_HNIN).toBeDefined();
  });

  it('Scenario: an overpayment return (kind 2) of 05/Oct is counted on its own date and is no collected money', async () => {
    await insertRefund(a.prisma, {
      saleId: s.s4.saleId,
      branch: B3,
      kind: RefundKind.OVERPAYMENT_RETURN,
      amount: 2_000n as Mmk,
      receipt: 'B3-RF-2026-OCT-00002',
      at: mmt('2026-10-05', '16:30'),
    });
    const body = (await get('E002', DAY)).body as Result;
    expect(metric(body, 'overpayment_returns_amount')).toBe(2_000);
    expect(metric(body, 'collected_amount')).toBe(47_000);
    const day = (await get('E002', '?from=2026-10-04&to=2026-10-04')).body as Result;
    expect(metric(day, 'overpayment_returns_amount')).toBe(0);
  });
});

describe('add-reports-sales · reports-dashboards · Report ③ flags KBZPay verified after the day was closed', () => {
  let a: SeededApp;
  let s: Scenario;
  let get: ReturnType<typeof callAs>;

  beforeAll(async () => {
    a = await seededApp(new Date('2026-10-06T10:00:00+06:30'));
    s = await seedSalesScenario(a.prisma);
    get = callAs(a);
  }, 60_000);
  afterAll(() => a.close());

  it('Scenario: Verified the next morning — 05/Oct closed at 9:05 PM, S3’s KBZPay verified at 9:00 AM on 06/Oct: count 1, after_close true; S2 verified before the close is not', async () => {
    await buildClosedDay(a.prisma, B3, '2026-10-05');
    await a.prisma.payments.update({
      where: { id: s.s3.payments[1] ?? '' },
      data: { verified_at: mmt('2026-10-06', '09:00'), verified_by_user_id: users.E002 },
    });
    const res = await get('E002', `${DAY}&detail=payments`);
    const body = res.body as Result;
    expect(metric(body, 'verified_after_close_count')).toBe(1);
    expect(metric(body, 'unverified_count')).toBe(0);
    expect(metric(body, 'verified_count')).toBe(2);
    const rows = body.detail?.rows ?? [];
    expect(
      rows.filter((row) => row.after_close === true).map((row) => row.reference),
    ).toStrictEqual(['KBZ0001234568']);
  });

  it('a day that is not closed flags nothing', async () => {
    const body = (await get('E002', '?from=2026-10-04&to=2026-10-04')).body as Result;
    expect(metric(body, 'verified_after_close_count')).toBe(0);
  });
});
