import { randomUUID } from 'node:crypto';

import { SaleAdjustmentType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type Scenario, mmt, seedSalesScenario } from './builders/report-scenario.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-sales tasks 4.1, 4.3 and 4.5 (tests first — money, date and scope rules) — spec "Report ② ranks
// barbers by effective performer", "Report ② shows phone capture and returning customers", "Report ② surfaces late
// entries, proxies and approvals per barber" and "No customer phone, name or commission figure in any report row"
// (P8.RPT.03 · P8-RULE-15 ② · D-KPI-01 · P4-RULE-15 · owner RS-M1 = A · RS6 ★). Monday 05/Oct/2026 6:00 PM MMT; the
// scenario rows of design.md; Ma Hnin is Manager (B3), Ko Aung (E004) a Barber, Ko Min (E005) a Barber at B3,
// Ko Htet (E006) a Barber at B1.
const { B1, B3 } = FIXTURE_IDS.branches;
const { employees } = FIXTURE_IDS;
const KO_AUNG = employees.E004;
const KO_MIN = employees.E005;
const KO_HTET = employees.E006;
const now = new Date('2026-10-05T18:00:00+06:30');

interface Cell {
  id: string;
  name_mm: string;
  name_en: string | null;
}
type Row = Record<string, unknown> & { employee: Cell | null };
interface Table {
  key: string;
  columns: { key: string; type: string; label_key: string }[];
  rows: Row[];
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
    comparison: {
      previous_value: number | null;
      change_percent: number | null;
      previous_from: string;
      previous_to: string;
    } | null;
  }[];
  breakdowns: Table[];
  detail: Table | null;
  flags: unknown[];
  notes: unknown[];
}

let t: SeededApp;
let rows: Scenario;

const call = async (person: 'E001' | 'E002' | 'E004', query: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/barber-performance${query}`).set('Cookie', cookie);
};
const metric = (res: Result, key: string): number | null | undefined =>
  res.summary.find((item) => item.key === key)?.value;
const byEmployee = (res: Result): Map<string, Row> => {
  const table = res.breakdowns.find((item) => item.key === 'by_employee');
  return new Map((table?.rows ?? []).map((row) => [row.employee?.id ?? '', row]));
};

beforeAll(async () => {
  t = await seededApp(now);
  rows = await seedSalesScenario(t.prisma);
}, 60_000);
afterAll(() => t.close());

describe('add-reports-sales · reports-dashboards · Report ② ranks barbers by effective performer', () => {
  it('Scenario: B3 on 05/Oct — Ko Aung 2 visits 24,000 (15,000 + 9,000), Ko Min 1 visit 3,000 (11,000 − 8,000)', async () => {
    const res = await call('E002', '?from=2026-10-05&to=2026-10-05');
    expect(res.status).toBe(200);
    const body = res.body as Result;
    expect(body.report_key).toBe('barber_performance');
    expect(body.scope).toStrictEqual({ level: 'branches', branch_ids: [B3] });
    const barbers = byEmployee(body);
    expect([...barbers.keys()].sort()).toStrictEqual([KO_AUNG, KO_MIN].sort());
    expect(barbers.get(KO_AUNG)).toMatchObject({
      visits: 2,
      service_revenue: 24_000,
      average: 12_000,
    });
    expect(barbers.get(KO_MIN)).toMatchObject({
      visits: 1,
      service_revenue: 3_000,
      average: 3_000,
    });
    // The summary counts each visit once and sums the barbers: 24,000 + 3,000 = 27,000 over 3 visits → 9,000.
    expect(metric(body, 'service_revenue_amount')).toBe(27_000);
    expect(metric(body, 'service_visits_count')).toBe(3);
    expect(metric(body, 'avg_per_visit_amount')).toBe(9_000);
    expect(body.summary.map((item) => item.unit)).toStrictEqual([
      'money',
      'count',
      'money',
      'percent',
    ]);
  });

  it('the product-only sale S5, the OPEN sale O1 and the incomplete visit X1 add no revenue and no visit', async () => {
    const res = await call('E002', '?from=2026-10-05&to=2026-10-05');
    const barbers = byEmployee(res.body as Result);
    // Ko Min: S3 only (O1 is OPEN); Ko Aung: S2 and S4 (X1 is an incomplete visit with a cancelled sale).
    expect(barbers.get(KO_MIN)?.visits).toBe(1);
    expect(barbers.get(KO_AUNG)?.visits).toBe(2);
    expect(rows.o1.saleId).not.toBe('');
  });

  it('Scenario: a refund lands on its own date — 04/Oct has Ko Min at 8,000 (S1), 05/Oct nets his 8,000 refund', async () => {
    const day = byEmployee((await call('E002', '?from=2026-10-04&to=2026-10-04')).body as Result);
    expect(day.get(KO_MIN)).toMatchObject({
      visits: 1,
      service_revenue: 8_000,
    });
    expect(day.get(KO_AUNG)).toBeUndefined();
    // 04/Oct – 05/Oct: Ko Min 8,000 (S1) + 11,000 (S3) − 8,000 (F1) = 11,000 over 2 visits → 5,500.
    const both = byEmployee((await call('E002', '?from=2026-10-04&to=2026-10-05')).body as Result);
    expect(both.get(KO_MIN)).toMatchObject({
      visits: 2,
      service_revenue: 11_000,
      average: 5_500,
    });
  });

  it('Scenario: employee filter — only Ko Min, and the summary follows the filter', async () => {
    const res = await call('E002', `?from=2026-10-05&to=2026-10-05&employee_id=${KO_MIN}`);
    const body = res.body as Result;
    expect([...byEmployee(body).keys()]).toStrictEqual([KO_MIN]);
    expect(metric(body, 'service_revenue_amount')).toBe(3_000);
    expect(metric(body, 'service_visits_count')).toBe(1);
    expect(body.filters).toStrictEqual({ employee_id: [KO_MIN] });
  });

  it('the company reads B1 as well: Ko Htet 1 visit 6,000; 27,000 + 6,000 = 33,000 over 4 visits → 8,250', async () => {
    const res = await call('E001', '?from=2026-10-05&to=2026-10-05');
    const body = res.body as Result;
    expect(body.scope.level).toBe('company');
    expect(byEmployee(body).get(KO_HTET)).toMatchObject({
      visits: 1,
      service_revenue: 6_000,
    });
    expect(metric(body, 'service_revenue_amount')).toBe(33_000);
    expect(metric(body, 'service_visits_count')).toBe(4);
    expect(metric(body, 'avg_per_visit_amount')).toBe(8_250);
    // Ma Hnin sees B3 only: Ko Htet is not on her screen.
    const manager = await call('E002', '?from=2026-10-05&to=2026-10-05');
    expect(byEmployee(manager.body as Result).has(KO_HTET)).toBe(false);
  });

  it('a period with no service visit answers zero revenue, no average and no capture rate', async () => {
    const res = await call('E002', '?from=2026-10-02&to=2026-10-02');
    const body = res.body as Result;
    expect(metric(body, 'service_revenue_amount')).toBe(0);
    expect(metric(body, 'service_visits_count')).toBe(0);
    expect(metric(body, 'avg_per_visit_amount')).toBeNull();
    expect(metric(body, 'phone_capture_rate_percent')).toBeNull();
    expect(byEmployee(body).size).toBe(0);
  });
});

describe('add-reports-sales · reports-dashboards · Report ② shows phone capture and returning customers', () => {
  it('Scenario: capture rate — Ko Aung 100 (2 ÷ 2), Ko Min 0 (0 ÷ 1), summary 66.67 (2 ÷ 3 × 100)', async () => {
    const body = (await call('E002', '?from=2026-10-05&to=2026-10-05')).body as Result;
    const barbers = byEmployee(body);
    expect(barbers.get(KO_AUNG)).toMatchObject({
      identified_visits: 2,
      phone_capture_rate_percent: 100,
    });
    expect(barbers.get(KO_MIN)).toMatchObject({
      identified_visits: 0,
      phone_capture_rate_percent: 0,
    });
    expect(metric(body, 'phone_capture_rate_percent')).toBe(66.67);
  });

  it('Scenario: returning customer — Ma Su (S1 on 04/Oct) counts for Ko Aung; Ko Phyo (first visit) does not', async () => {
    const barbers = byEmployee(
      (await call('E002', '?from=2026-10-05&to=2026-10-05')).body as Result,
    );
    expect(barbers.get(KO_AUNG)?.returning_customers).toBe(1);
    expect(barbers.get(KO_MIN)?.returning_customers).toBe(0);
  });
});

describe('add-reports-sales · reports-dashboards · Report ② surfaces late entries, proxies and approvals per barber', () => {
  it('Scenario: B3 on 05/Oct — the per-barber flags, requests and incomplete visits', async () => {
    const barbers = byEmployee(
      (await call('E002', '?from=2026-10-05&to=2026-10-05')).body as Result,
    );
    expect(barbers.get(KO_AUNG)).toMatchObject({
      late_entries: 0,
      proxy_recorded: 1,
      recorded_for_others: 0,
      proxy_collected: 1,
      discount_code_uses: 1,
      requests_requested: 0,
      requests_approved: 0,
      requests_rejected: 0,
      price_overrides: 0,
      incomplete_visits: 1,
    });
    expect(barbers.get(KO_MIN)).toMatchObject({
      late_entries: 1,
      proxy_recorded: 0,
      recorded_for_others: 1,
      proxy_collected: 0,
      discount_code_uses: 0,
      requests_requested: 1,
      requests_approved: 0,
      requests_rejected: 1,
      incomplete_visits: 0,
    });
  });

  it('a discount request counts on the MMT date of requested_at: 05/Oct 1:32 PM is not in 04/Oct', async () => {
    const before = byEmployee(
      (await call('E002', '?from=2026-10-04&to=2026-10-04')).body as Result,
    );
    expect(before.get(KO_MIN)?.requests_requested ?? 0).toBe(0);
  });

  it('the by_employee totals row counts a visit once and sums the rest', async () => {
    const body = (await call('E002', '?from=2026-10-05&to=2026-10-05')).body as Result;
    const table = body.breakdowns.find((item) => item.key === 'by_employee');
    expect(table?.totals).toMatchObject({
      visits: 3,
      service_revenue: 27_000,
      identified_visits: 2,
      phone_capture_rate_percent: 66.67,
      late_entries: 1,
      proxy_recorded: 1,
      recorded_for_others: 1,
      proxy_collected: 1,
      discount_code_uses: 1,
      requests_requested: 1,
      requests_rejected: 1,
      incomplete_visits: 1,
    });
    expect(table?.total_rows).toBe(2);
    // The column keys are those of the owner text sheet (design D10), so their label keys exist.
    expect(table?.columns.map((column) => column.key)).toStrictEqual([
      'employee',
      'visits',
      'service_revenue',
      'average',
      'identified_visits',
      'phone_capture_rate_percent',
      'returning_customers',
      'late_entries',
      'proxy_recorded',
      'recorded_for_others',
      'proxy_collected',
      'discount_code_uses',
      'requests_requested',
      'requests_approved',
      'requests_rejected',
      'price_overrides',
      'incomplete_visits',
    ]);
    expect(
      table?.columns.every((column) => column.label_key.startsWith('report.barber_performance.')),
    ).toBe(true);
  });
});

describe('add-reports-sales · reports-dashboards · No customer phone, name or commission figure in any report row', () => {
  it('Scenario: barber performance without commission — no column key holds "commission" and no customer text appears', async () => {
    const res = await call('E001', '?from=2026-10-05&to=2026-10-05&detail=visits');
    const body = res.body as Result;
    const keys = [
      ...body.breakdowns.flatMap((table) => table.columns.map((column) => column.key)),
      ...(body.detail?.columns.map((column) => column.key) ?? []),
      ...Object.keys(body.detail?.rows[0] ?? {}),
    ];
    expect(keys.some((key) => key.includes('commission'))).toBe(false);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('+95977123456');
    expect(text).not.toContain('Ma Su');
    // `returning_customers` is a count; a customer's name, phone or id is never a member.
    expect(text).not.toMatch(/"(phone|customer_name|customer_phone|customer_id)"/);
  });
});

describe('add-reports-sales · reports-dashboards · Report ② detail=visits', () => {
  it('lists one row per visit and effective performer, newest first, with its flags and net line amount', async () => {
    const res = await call('E001', '?from=2026-10-05&to=2026-10-05&detail=visits');
    const body = res.body as Result;
    const detail = body.detail;
    expect(detail?.key).toBe('visits');
    expect(detail?.total_rows).toBe(4);
    expect(detail?.columns.map((column) => column.key)).toStrictEqual([
      'business_date',
      'branch',
      'performer',
      'receipt_number',
      'services',
      'service_revenue',
      'identified',
      'late_entry',
      'proxy_recorded',
      'recorded_by',
    ]);
    // Newest first by the sale's finish: S3 1:30 PM, S4 1:00 PM, S6 12:00, S2 10:42 AM.
    expect(detail?.rows.map((row) => row.receipt_number)).toStrictEqual([
      'B3-2026-OCT-00004',
      'B3-2026-OCT-00003',
      'B1-2026-OCT-00001',
      'B3-2026-OCT-00002',
    ]);
    const [s3, s4] = detail?.rows ?? [];
    expect(s3).toMatchObject({
      business_date: '2026-10-05',
      services: 'Haircut, Shave',
      service_revenue: 11_000,
      identified: false,
      late_entry: true,
      proxy_recorded: false,
    });
    // S4: Haircut 10,000 less the 1,000 REGULAR10 line discount, performed by Ko Aung, recorded by Ko Min.
    expect(s4).toMatchObject({
      services: 'Haircut',
      service_revenue: 9_000,
      identified: true,
      proxy_recorded: true,
    });
    expect((s4?.performer as unknown as Cell).id).toBe(KO_AUNG);
    expect((s4?.recorded_by as unknown as Cell).id).toBe(KO_MIN);
    expect((s4?.branch as unknown as Cell).id).toBe(B3);
    expect(detail?.totals).toMatchObject({ service_revenue: 41_000 });
  });

  it('pages by keyset (limit 2) and sorts by service_revenue', async () => {
    const first = (await call('E001', '?from=2026-10-05&to=2026-10-05&detail=visits&limit=2'))
      .body as Result;
    expect(first.detail?.rows).toHaveLength(2);
    expect(first.detail?.next_cursor).not.toBeNull();
    const cursor = encodeURIComponent(first.detail?.next_cursor ?? '');
    const second = (
      await call('E001', `?from=2026-10-05&to=2026-10-05&detail=visits&limit=2&cursor=${cursor}`)
    ).body as Result;
    expect(second.detail?.rows.map((row) => row.receipt_number)).toStrictEqual([
      'B1-2026-OCT-00001',
      'B3-2026-OCT-00002',
    ]);
    expect(second.detail?.next_cursor).toBeNull();
    const top = (
      await call(
        'E001',
        '?from=2026-10-05&to=2026-10-05&detail=visits&sort=-service_revenue&limit=1',
      )
    ).body as Result;
    expect(top.detail?.rows[0]).toMatchObject({
      receipt_number: 'B3-2026-OCT-00002',
      service_revenue: 15_000,
    });
  });

  it('refuses an unknown sort key, a limit above 100 and an unknown detail with 400 validation', async () => {
    for (const query of [
      '&detail=visits&sort=customer_phone',
      '&detail=visits&limit=101',
      '&detail=payments',
    ]) {
      const res = await call('E001', `?from=2026-10-05&to=2026-10-05${query}`);
      expect(res.status, query).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation' });
    }
  });

  it('a Manager reads the detail of her own branch only', async () => {
    const res = await call('E002', '?from=2026-10-05&to=2026-10-05&detail=visits');
    expect((res.body as Result).detail?.total_rows).toBe(3);
  });
});

describe('add-reports-sales · reports-dashboards · Report ② compare', () => {
  it('Scenario: 05/Oct against 04/Oct — 27,000 vs 8,000 is +237.5 %, 3 visits vs 1 is +200 %', async () => {
    const body = (await call('E002', '?from=2026-10-05&to=2026-10-05&compare=true')).body as Result;
    const of = (key: string) => body.summary.find((item) => item.key === key)?.comparison;
    // (27,000 − 8,000) ÷ 8,000 × 100 = 237.5 ; (3 − 1) ÷ 1 × 100 = 200 ; (9,000 − 8,000) ÷ 8,000 × 100 = 12.5
    expect(of('service_revenue_amount')).toStrictEqual({
      previous_value: 8_000,
      change_percent: 237.5,
      previous_from: '2026-10-04',
      previous_to: '2026-10-04',
    });
    expect(of('service_visits_count')?.change_percent).toBe(200);
    expect(of('avg_per_visit_amount')?.change_percent).toBe(12.5);
    // Capture 66.67 against 100 (S1's Ma Su): (66.67 − 100) ÷ 100 × 100 = −33.33.
    expect(of('phone_capture_rate_percent')?.change_percent).toBe(-33.33);
  });

  it('Scenario: nothing to compare with — the previous value and the change are null', async () => {
    const body = (await call('E002', '?from=2026-10-03&to=2026-10-03&compare=true')).body as Result;
    expect(body.summary.every((item) => item.comparison?.change_percent === null)).toBe(true);
    const [first] = body.summary;
    expect(first?.comparison?.previous_from).toBe('2026-10-02');
  });
});

describe('add-reports-sales · reports-dashboards · A report needs its code for every branch it reads (②)', () => {
  it('Scenario: Manager asks for another branch — 403 out_of_scope', async () => {
    const res = await call('E002', `?from=2026-10-05&to=2026-10-05&branch_id=${B1}`);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'out_of_scope' });
  });

  it('Scenario: Barber has no report — 403 forbidden with context.required', async () => {
    const res = await call('E004', '?from=2026-10-05&to=2026-10-05');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'report_barber_performance.view' },
    });
  });

  it('the catalogue lists ② for a Manager and an Admin with its filter and detail', async () => {
    const { cookie } = await t.signIn('E002');
    const res = await t.http.get('/api/v1/reports').set('Cookie', cookie);
    const item = (res.body as { items: Record<string, unknown>[] }).items.find(
      (entry) => entry.key === 'barber_performance',
    );
    expect(item).toStrictEqual({
      key: 'barber_performance',
      number: 2,
      path: '/reports/barber-performance',
      code: 'report_barber_performance.view',
      level: 'branch',
      default_preset: 'this_month',
      filters: ['employee_id'],
      details: ['visits'],
      export_allowed: false,
    });
  });
});

describe('add-reports-sales · reports-dashboards · Report ② reads a fixed number of statements (CG-DB-09)', () => {
  it('sends the same statements for a day at one branch and for the whole month at the company', async () => {
    const run = async (person: 'E001' | 'E002', query: string): Promise<string[]> => {
      const { cookie } = await t.signIn(person);
      return statementsOf(() =>
        t.http.get(`/api/v1/reports/barber-performance${query}`).set('Cookie', cookie),
      );
    };
    const day = await run('E002', '?from=2026-10-05&to=2026-10-05&compare=true&detail=visits');
    const month = await run('E001', '?from=2026-10-01&to=2026-10-05&compare=true&detail=visits');
    // The statements that read the report's tables: 6 families + 1 for the names + 2 for the previous period's
    // summary + 3 for the detail page (rows, count, totals) = 12, whatever the branches and the days.
    const reads = (sent: string[]) =>
      sent.filter((sql) => /sale_items|discount_requests|visits|FROM employees/.test(sql));
    expect(reads(day)).toHaveLength(12);
    expect(reads(month)).toHaveLength(12);
  });
});

// The PERFORMER adjustment writes a row that changes every later figure, so these scenarios have their own app.
describe('add-reports-sales · reports-dashboards · Report ② follows the effective performer (P4-RULE-15)', () => {
  let a: SeededApp;
  let sc: Scenario;
  const adjust = (saleId: string, itemId: string, to: string, at: Date) =>
    a.prisma.sale_adjustments.create({
      data: {
        id: randomUUID(),
        sale_id: saleId,
        adjustment_type: SaleAdjustmentType.PERFORMER,
        sale_item_id: itemId,
        new_employee_id: to,
        reason: 'Wrong barber chosen',
        adjusted_by_user_id: FIXTURE_IDS.users.E001,
        adjusted_at: at,
      },
    });
  const get = async (query: string) => {
    const { cookie } = await a.signIn('E002');
    return (await a.http.get(`/api/v1/reports/barber-performance${query}`).set('Cookie', cookie))
      .body as Result;
  };

  beforeAll(async () => {
    a = await seededApp(now);
    sc = await seedSalesScenario(a.prisma);
  }, 60_000);
  afterAll(() => a.close());

  it('Scenario: S3 Shave moves from Ko Min to Ko Aung — Ko Aung 3 visits 27,000, Ko Min 1 visit 0, summary unchanged', async () => {
    await adjust(sc.s3.saleId, sc.s3.items[1] ?? '', KO_AUNG, mmt('2026-10-05', '17:45'));
    const body = await get('?from=2026-10-05&to=2026-10-05');
    const barbers = byEmployee(body);
    // Ko Aung: 15,000 + 9,000 + 3,000 (Shave) = 27,000. Ko Min: Haircut 8,000 − 8,000 refunded (F1) = 0.
    expect(barbers.get(KO_AUNG)).toMatchObject({
      visits: 3,
      service_revenue: 27_000,
      average: 9_000,
    });
    expect(barbers.get(KO_MIN)).toMatchObject({
      visits: 1,
      service_revenue: 0,
      average: 0,
    });
    expect(metric(body, 'service_revenue_amount')).toBe(27_000);
    expect(metric(body, 'service_visits_count')).toBe(3);
    // The visit S3 now has two performers: the visit-level flags follow the performer (late entry for both).
    expect(barbers.get(KO_AUNG)?.late_entries).toBe(1);
    expect(barbers.get(KO_MIN)?.late_entries).toBe(1);
  });

  it('a PERFORMER change on S1 (04/Oct) moves its 8,000 refund of 05/Oct to the new barber', async () => {
    await adjust(sc.s1.saleId, sc.s1.items[0] ?? '', KO_AUNG, mmt('2026-10-05', '17:50'));
    const body = await get('?from=2026-10-05&to=2026-10-05');
    const barbers = byEmployee(body);
    // Ko Aung: 27,000 − 8,000 (the refund of the line he now performed) = 19,000 over 3 visits → 6,333.33 → 6,333.
    expect(barbers.get(KO_AUNG)).toMatchObject({
      visits: 3,
      service_revenue: 19_000,
      average: 6_333,
    });
    // Ko Min keeps S3's Haircut 8,000 and loses the refund: 8,000.
    expect(barbers.get(KO_MIN)).toMatchObject({
      visits: 1,
      service_revenue: 8_000,
    });
    expect(metric(body, 'service_revenue_amount')).toBe(27_000);
    // 04/Oct: S1's Haircut now counts for Ko Aung.
    const day = byEmployee(await get('?from=2026-10-04&to=2026-10-04'));
    expect(day.get(KO_AUNG)).toMatchObject({
      visits: 1,
      service_revenue: 8_000,
    });
    expect(day.has(KO_MIN)).toBe(false);
  });
});
