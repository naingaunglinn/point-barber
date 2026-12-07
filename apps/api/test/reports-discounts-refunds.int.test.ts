import { randomUUID } from 'node:crypto';

import { DiscountType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { seedSalesScenario } from './builders/report-scenario.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-sales tasks 5.3 and 5.5 (tests first — money and date rules) — spec "Report ④ shows discounts by code
// and by barber" and "Report ④ shows refunds on the refund date and adjustments with reasons" (P8.RPT.05 ·
// P8-RULE-15 ④ · D-PAY-04 / 05 · P4-RULE-14 / 15 · owner F6 · readings 6, 12 · RS6 ★). Monday 05/Oct/2026 6:00 PM MMT;
// the scenario rows S1 – S6, F1 and A1 of design.md; U Kyaw Zin is Admin, Ma Hnin Manager (B3), Ko Aung (E004) and
// Ko Min (E005) Barbers at B3.
const { B1, B3 } = FIXTURE_IDS.branches;
const { employees, users } = FIXTURE_IDS;
const KO_AUNG = employees.E004;
const KO_MIN = employees.E005;
const now = new Date('2026-10-05T18:00:00+06:30');
const DAY = '?from=2026-10-05&to=2026-10-05';

interface Cell {
  id: string;
  name_mm: string;
  name_en: string | null;
  code?: string;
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

let t: SeededApp;
let off15: string;

const call = async (person: FixturePerson, query: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/discounts-refunds${query}`).set('Cookie', cookie);
};

beforeAll(async () => {
  t = await seededApp(now);
  await seedSalesScenario(t.prisma);
  const company = await t.prisma.companies.findFirstOrThrow({ select: { id: true } });
  off15 = randomUUID();
  await t.prisma.discount_codes.create({
    data: {
      id: off15,
      company_id: company.id,
      code: 'OFF15',
      name_mm: 'OFF15',
      discount_type: DiscountType.PERCENT,
      discount_percent: 15,
      created_by_user_id: users.E001,
    },
  });
}, 60_000);
afterAll(() => t.close());

describe('add-reports-sales · reports-dashboards · Report ④ shows discounts by code and by barber', () => {
  it('Scenario: B3 on 05/Oct — discount 1,000, REGULAR10 used once, 1 request rejected', async () => {
    const res = await call('E002', DAY);
    expect(res.status).toBe(200);
    const body = res.body as Result;
    expect(body.report_key).toBe('discounts_refunds');
    expect(body.scope).toStrictEqual({ level: 'branches', branch_ids: [B3] });
    expect(metric(body, 'discount_amount')).toBe(1_000);
    expect(metric(body, 'code_uses_count')).toBe(1);
    expect([
      metric(body, 'requests_count'),
      metric(body, 'approved_count'),
      metric(body, 'rejected_count'),
    ]).toStrictEqual([1, 0, 1]);
    const codes = breakdown(body, 'by_code').rows;
    expect(codes).toHaveLength(1);
    expect(codes[0]).toMatchObject({ uses: 1, amount: 1_000 });
    expect((codes[0]?.code as Cell).code).toBe('REGULAR10');
    expect((codes[0]?.branches as Cell[]).map((branch) => branch.id)).toStrictEqual([B3]);
  });

  it('Scenario: by barber — Ko Aung 1 code use and 1,000; Ko Min 1 request, 0 approved, 1 rejected', async () => {
    const body = (await call('E002', DAY)).body as Result;
    const rows = breakdown(body, 'by_barber').rows;
    const row = (name: string) => rows.find((item) => nameOf(item.employee) === name);
    expect(row('Ko Aung')).toMatchObject({
      code_uses: 1,
      discount_amount: 1_000,
      requests_requested: 0,
    });
    expect(row('Ko Min')).toMatchObject({
      code_uses: 0,
      discount_amount: 0,
      requests_requested: 1,
      requests_approved: 0,
      requests_rejected: 1,
    });
    expect(rows).toHaveLength(2);
  });

  it('Scenario: Code filter — OFF15 gives discount 0 and an empty by_code', async () => {
    const body = (await call('E002', `${DAY}&discount_code_id=${off15}`)).body as Result;
    expect(metric(body, 'discount_amount')).toBe(0);
    expect(metric(body, 'code_uses_count')).toBe(0);
    expect(breakdown(body, 'by_code').rows).toStrictEqual([]);
    expect(body.filters).toStrictEqual({ discount_code_id: [off15] });
  });

  it('the employee filter narrows by_barber and the requests to that barber', async () => {
    const body = (await call('E002', `${DAY}&employee_id=${KO_MIN}`)).body as Result;
    expect(breakdown(body, 'by_barber').rows.map((row) => nameOf(row.employee))).toStrictEqual([
      'Ko Min',
    ]);
    expect(metric(body, 'requests_count')).toBe(1);
    const aung = (await call('E002', `${DAY}&employee_id=${KO_AUNG}`)).body as Result;
    expect(metric(aung, 'requests_count')).toBe(0);
    expect(breakdown(aung, 'by_barber').rows.map((row) => nameOf(row.employee))).toStrictEqual([
      'Ko Aung',
    ]);
  });

  it('OPEN sales and other branches add nothing; the company has the same discount (S6 has none)', async () => {
    const admin = (await call('E001', DAY)).body as Result;
    expect(admin.scope.level).toBe('company');
    expect(metric(admin, 'discount_amount')).toBe(1_000);
  });

  it('compare — 1,000 against 04/Oct (no discount) has a null change', async () => {
    const body = (await call('E002', `${DAY}&compare=true`)).body as Result;
    expect(body.summary.find((item) => item.key === 'discount_amount')?.comparison).toMatchObject({
      previous_value: 0,
      change_percent: null,
    });
  });
});

describe('add-reports-sales · reports-dashboards · Report ④ shows refunds on the refund date and adjustments with reasons', () => {
  it('Scenario: B3 on 05/Oct — 1 refund of 8,000 in Cash, 1 adjustment (OTHER), no overpayment return', async () => {
    const body = (await call('E002', `${DAY}&detail=refunds`)).body as Result;
    expect([
      metric(body, 'refunds_count'),
      metric(body, 'refunds_amount'),
      metric(body, 'overpayment_returns_amount'),
      metric(body, 'adjustments_count'),
    ]).toStrictEqual([1, 8_000, 0, 1]);
    const methods = breakdown(body, 'refunds_by_method').rows;
    expect(methods).toHaveLength(1);
    expect(methods[0]).toMatchObject({ refunds_count: 1, amount: 8_000 });
    expect(nameOf(methods[0]?.method)).toBe('Cash');
    expect(breakdown(body, 'adjustments_by_type').rows).toStrictEqual([
      { type: 9, adjustments_count: 1 },
    ]);
    const detail = body.detail;
    expect(detail?.key).toBe('refunds');
    expect(detail?.total_rows).toBe(1);
    expect(detail?.rows[0]).toMatchObject({
      refund_receipt_number: 'B3-RF-2026-OCT-00001',
      original_receipt: 'B3-2026-OCT-00001',
      original_date: '2026-10-04',
      amount: 8_000,
      reason: 'Customer unhappy',
    });
    expect(nameOf(detail?.rows[0]?.method)).toBe('Cash');
    expect(nameOf(detail?.rows[0]?.refunded_by)).toBe('U Kyaw Zin');
  });

  it('Scenario: The refund is not in the original sale’s period — 04/Oct has none', async () => {
    const body = (await call('E002', '?from=2026-10-04&to=2026-10-04')).body as Result;
    expect([metric(body, 'refunds_count'), metric(body, 'refunds_amount')]).toStrictEqual([0, 0]);
    expect(breakdown(body, 'refunds_by_method').rows).toStrictEqual([]);
  });

  it('Scenario: Adjustments detail — one row: S2’s receipt, OTHER, the reason, U Kyaw Zin, 5:30 PM', async () => {
    const body = (await call('E002', `${DAY}&detail=adjustments`)).body as Result;
    expect(body.detail?.key).toBe('adjustments');
    expect(body.detail?.rows).toHaveLength(1);
    expect(body.detail?.rows[0]).toMatchObject({
      receipt_number: 'B3-2026-OCT-00002',
      type: 9,
      reason: 'Customer asked for a copy',
      adjusted_at: '2026-10-05T11:00:00.000Z',
    });
    expect(nameOf(body.detail?.rows[0]?.adjusted_by)).toBe('U Kyaw Zin');
  });

  it('Requests detail — S3’s rejected request by Ko Min, decided by Ma Hnin, with the percent asked and no amount', async () => {
    const body = (await call('E002', `${DAY}&detail=requests`)).body as Result;
    expect(body.detail?.key).toBe('requests');
    expect(body.detail?.rows).toHaveLength(1);
    const row = body.detail?.rows[0];
    expect(row).toMatchObject({ receipt_or_visit: 'B3-2026-OCT-00004', status: 3, amount: null });
    expect(nameOf(row?.requested_by)).toBe('Ko Min');
    expect(nameOf(row?.decided_by)).toBe('Ma Hnin');
  });

  it('details sort by their keys and refuse others; no detail without `detail`', async () => {
    const asc = (await call('E002', `${DAY}&detail=refunds&sort=-amount`)).body as Result;
    expect(asc.detail?.rows).toHaveLength(1);
    for (const query of [
      `${DAY}&detail=refunds&sort=-reason`,
      `${DAY}&detail=requests&sort=-amount`,
      `${DAY}&detail=adjustments&sort=-type`,
    ]) {
      const res = await call('E002', query);
      expect([res.status, res.body.code], query).toStrictEqual([400, 'validation']);
    }
    expect(((await call('E002', DAY)).body as Result).detail).toBeNull();
  });

  it('no customer phone or name and no commission member in any row', async () => {
    for (const detail of ['refunds', 'requests', 'adjustments']) {
      const res = await call('E001', `${DAY}&detail=${detail}`);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('+95977123456');
      expect(text).not.toContain('Ma Su');
      expect(text).not.toContain('commission');
    }
  });

  it('a Barber has no report (403 forbidden); Ma Hnin asking for B1 is 403 out_of_scope', async () => {
    const barber = await call('E004', DAY);
    expect([barber.status, barber.body.code]).toStrictEqual([403, 'forbidden']);
    expect(barber.body.context).toMatchObject({ required: 'report_discounts_refunds.view' });
    const other = await call('E002', `${DAY}&branch_id=${B1}`);
    expect([other.status, other.body.code]).toStrictEqual([403, 'out_of_scope']);
  });

  it('runs a fixed number of statements, with and without a detail page and compare', async () => {
    const run = async (person: 'E001' | 'E002', query: string) => {
      const { cookie } = await t.signIn(person);
      const sent = await statementsOf(() =>
        t.http.get(`/api/v1/reports/discounts-refunds${query}`).set('Cookie', cookie),
      );
      return sent.filter((sql) =>
        /FROM sales|FROM refunds|FROM discount_requests|FROM sale_adjustments/.test(sql),
      ).length;
    };
    const day = await run('E002', `${DAY}&detail=refunds&limit=1&compare=true`);
    const month = await run('E001', '?from=2026-10-01&to=2026-10-05&detail=refunds&compare=true');
    const empty = await run('E002', '?from=2026-01-01&to=2026-01-02&detail=refunds&compare=true');
    expect(month).toBe(day);
    expect(empty).toBe(day);
    expect(await run('E002', `${DAY}&compare=true`)).toBe(day - 3);
  });
});
