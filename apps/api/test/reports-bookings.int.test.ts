import { BookingStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { SCENARIO_PHONES, seedBookingScenario } from './builders/report-ops-bookings.js';
import { mmt, seedSalesScenario } from './builders/report-scenario.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-operations tasks 1.7, 3.1, 3.3, 3.4 — report ⑨ Bookings & customers, the booking members (P8.RPT.10 ·
// P8-RULE-15 ⑨ · D-BKG-17 / 18 · P3-RULE-07 / 13 · owner CM2 · OP4 / OP5 ★ · owner OP-S2 = A): bookings by their
// business date, no-shows and reschedules, by day / barber / cancel reason, the bookings detail without phones and
// `compare`; task 3.3 the customer members by the visit date (OP6 ★) through the port booking declares and sales
// implements. Scenario rows BK0 – BK6 and S1 – S6 of design.md. Monday 05/Oct/2026 6:00 PM MMT; U Kyaw Zin is Admin, Ma Hnin Manager (B3),
// Ko Zaw Manager (B1), Ko Aung Barber (B3, E004), Ko Min Barber (B3, E005).
const { B1, B3 } = FIXTURE_IDS.branches;
const { E004, E005 } = FIXTURE_IDS.employees;
const NOW = new Date('2026-10-05T18:00:00+06:30');
let t: SeededApp;
let bk: readonly string[] = [];

beforeAll(async () => {
  t = await seededApp(NOW);
  await seedSalesScenario(t.prisma);
  bk = (await seedBookingScenario(t.prisma)).bk;
}, 90_000);
afterAll(() => t.close());

const get = async (person: FixturePerson, query = '') => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/bookings-customers${query}`).set('Cookie', cookie);
};

interface Cell {
  id: string;
  name_en: string | null;
}
interface Table {
  key: string;
  columns: { key: string }[];
  rows: Record<string, unknown>[];
  total_rows?: number | null;
  next_cursor: string | null;
}
interface Body {
  summary: {
    key: string;
    value: number | null;
    comparison: { previous_value: number | null; change_percent: number | null } | null;
  }[];
  breakdowns: Table[];
  detail: Table | null;
}
const table = (body: Body, key: string): Table => {
  const found = body.breakdowns.find((candidate) => candidate.key === key);
  if (found === undefined) throw new Error(`no breakdown ${key}`);
  return found;
};
const metric = (body: Body, key: string) => body.summary.find((entry) => entry.key === key);
const value = (body: Body, key: string) => metric(body, key)?.value;
const nameOf = (cell: unknown): string | null => (cell as Cell | null)?.name_en ?? null;

describe('add-reports-operations · reports-dashboards · Scenario rows BK0 – BK6', () => {
  it('hold the levels of design.md: seven bookings, BK5 rescheduled once, BK3 / BK4 cancelled', async () => {
    expect(bk).toHaveLength(7);
    const rows = await t.prisma.bookings.findMany({
      where: { id: { in: [...bk] } },
      select: { id: true, status: true, channel: true, location_type: true, business_date: true },
    });
    const of = (id: string | undefined) => rows.find((row) => row.id === id);
    expect(of(bk[3])?.status).toBe(BookingStatus.CANCELLED);
    expect(of(bk[4])?.status).toBe(BookingStatus.CANCELLED);
    expect(of(bk[5])?.location_type).toBe(2);
    expect(businessDateOf(of(bk[6])?.business_date ?? new Date(0))).toBe('2026-10-08');
    const moves = await t.prisma.audit_events.count({
      where: { action: 'booking.reschedule', entity_id: { in: [...bk] } },
    });
    expect(moves).toBe(1);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ counts bookings by their date', () => {
  it('Scenario: B3 today — 5 bookings, online 2, staff 3, 40 %, completed 2, cancelled 2 (customer 1, system 1)', async () => {
    const res = await get('E002');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      report_key: 'bookings_customers',
      period: { from: '2026-10-05', to: '2026-10-05' },
      scope: { level: 'branches', branch_ids: [B3] },
    });
    const body = res.body as Body;
    expect(Object.fromEntries(body.summary.map((entry) => [entry.key, entry.value]))).toMatchObject(
      {
        bookings_count: 5,
        online_count: 2,
        staff_count: 3,
        online_share_percent: 40,
        completed_count: 2,
        cancelled_count: 2,
        cancelled_by_customer_count: 1,
        cancelled_by_staff_count: 0,
        cancelled_by_system_count: 1,
      },
    );
  });

  it('Scenario: Channel filter — channel=1 gives 2 bookings and no staff booking', async () => {
    const body = (await get('E002', '?channel=1')).body as Body;
    expect([value(body, 'bookings_count'), value(body, 'staff_count')]).toStrictEqual([2, 0]);
  });

  it('Scenario: Home bookings — location_type=2 gives BK5 only', async () => {
    const body = (await get('E002', '?location_type=2')).body as Body;
    expect(value(body, 'bookings_count')).toBe(1);
  });

  it('the booked_employee_id filter keeps Ko Aung (3) or Ko Min (2), or both', async () => {
    const aung = (await get('E002', `?booked_employee_id=${E004}`)).body as Body;
    const min = (await get('E002', `?booked_employee_id=${E005}`)).body as Body;
    const both = (await get('E002', `?booked_employee_id=${E004}&booked_employee_id=${E005}`))
      .body as Body;
    expect([
      value(aung, 'bookings_count'),
      value(min, 'bookings_count'),
      value(both, 'bookings_count'),
    ]).toStrictEqual([3, 2, 5]);
  });

  it('a share of an empty period is null, not 0', async () => {
    const body = (await get('E002', '?from=2026-10-06&to=2026-10-06')).body as Body;
    expect([value(body, 'bookings_count'), value(body, 'online_share_percent')]).toStrictEqual([
      0,
      null,
    ]);
  });

  it('Scenario: Inside the window — 05/Oct to 19/Oct (today + 14) counts BK6 on 08/Oct', async () => {
    const res = await get('E002', '?from=2026-10-05&to=2026-10-19');
    expect(res.status).toBe(200);
    expect(value(res.body as Body, 'bookings_count')).toBe(6);
  });

  it('Scenario: One day beyond the window — 20/Oct is 422 date_in_future', async () => {
    const res = await get('E002', '?from=2026-10-05&to=2026-10-20');
    expect([res.status, res.body.code]).toStrictEqual([422, 'date_in_future']);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ counts no-shows and reschedules', () => {
  it('Scenario: B3 today — no_show_count 1 (BK4, timer) and reschedule_count 1 (BK5)', async () => {
    const body = (await get('E002')).body as Body;
    expect([value(body, 'no_show_count'), value(body, 'reschedule_count')]).toStrictEqual([1, 1]);
  });

  it('Scenario: The day the booking left — 04/Oct has BK0 and no reschedule', async () => {
    const body = (await get('E002', '?from=2026-10-04&to=2026-10-04')).body as Body;
    expect([value(body, 'bookings_count'), value(body, 'reschedule_count')]).toStrictEqual([1, 0]);
  });

  it('a no-show is also a cancellation: cancelled_count includes it', async () => {
    const body = (await get('E002')).body as Body;
    expect(Number(value(body, 'cancelled_count'))).toBeGreaterThanOrEqual(
      Number(value(body, 'no_show_count')),
    );
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ counts customers by the visit date', () => {
  const customers = (body: Body) =>
    Object.fromEntries(
      [
        'customers_served_count',
        'returning_customers_count',
        'new_customers_count',
        'returning_rate_percent',
        'unidentified_visits_count',
      ].map((key) => [key, value(body, key)]),
    );

  it('Scenario: B3 today — served 2, returning 1 (Ma Su, S1 on 04/Oct), new 1, rate 50, unidentified 1 (S3; S5 is product-only)', async () => {
    expect(customers((await get('E002')).body as Body)).toStrictEqual({
      customers_served_count: 2,
      returning_customers_count: 1,
      new_customers_count: 1,
      returning_rate_percent: 50,
      unidentified_visits_count: 1,
    });
  });

  it('Scenario: Filters leave the customer members alone — channel=1, location_type=2 and a barber change none of them', async () => {
    const plain = customers((await get('E002')).body as Body);
    for (const query of ['?channel=1', '?location_type=2', `?booked_employee_id=${E005}`]) {
      expect(customers((await get('E002', query)).body as Body), query).toStrictEqual(plain);
    }
  });

  it('a first visit has no earlier visit: 04/Oct has Ma Su served, new, rate 0 and nobody unidentified', async () => {
    expect(
      customers((await get('E002', '?from=2026-10-04&to=2026-10-04')).body as Body),
    ).toStrictEqual({
      customers_served_count: 1,
      returning_customers_count: 0,
      new_customers_count: 1,
      returning_rate_percent: 0,
      unidentified_visits_count: 0,
    });
  });

  it('an empty period has no rate (null), not 0', async () => {
    const body = (await get('E002', '?from=2026-10-06&to=2026-10-06')).body as Body;
    expect(customers(body)).toStrictEqual({
      customers_served_count: 0,
      returning_customers_count: 0,
      new_customers_count: 0,
      returning_rate_percent: null,
      unidentified_visits_count: 0,
    });
  });

  it('reads the branches of the grant: the company also counts the B1 visit S6 (no customer) as unidentified', async () => {
    const hnin = (await get('E002')).body as Body;
    const admin = (await get('E001')).body as Body;
    expect([
      value(hnin, 'unidentified_visits_count'),
      value(admin, 'unidentified_visits_count'),
    ]).toStrictEqual([1, 2]);
  });

  it('compare fills the customer members too: 2 served today against 1 yesterday is 100 %', async () => {
    const body = (await get('E002', '?compare=true')).body as Body;
    expect(metric(body, 'customers_served_count')).toMatchObject({
      value: 2,
      comparison: { previous_value: 1, change_percent: 100 },
    });
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ groups bookings by day, barber and cancel reason', () => {
  it('Scenario: B3 today — Ko Aung 3 bookings / 2 completed; Ko Min 2 / 2 cancelled / 1 no-show', async () => {
    const body = (await get('E002')).body as Body;
    const rows = table(body, 'by_barber').rows;
    const row = (name: string) => rows.find((r) => nameOf(r.employee) === name);
    expect(row('Ko Aung')).toMatchObject({
      bookings_count: 3,
      completed_count: 2,
      cancelled_count: 0,
      no_show_count: 0,
    });
    expect(row('Ko Min')).toMatchObject({
      bookings_count: 2,
      completed_count: 0,
      cancelled_count: 2,
      no_show_count: 1,
    });
  });

  it('Scenario: B3 today — cancellations by reason and actor', async () => {
    const body = (await get('E002')).body as Body;
    const rows = table(body, 'cancellations_by_reason').rows;
    expect(
      rows
        .map((r) => [nameOf(r.reason), r.actor, r.count])
        .sort((a, b) => Number(a[1]) - Number(b[1])),
    ).toStrictEqual([
      ['Customer wants to change', 1, 1],
      ['Customer no-show', 3, 1],
    ]);
  });

  it('by_day lists each business date of the period once, oldest first', async () => {
    const body = (await get('E002', '?from=2026-10-04&to=2026-10-08')).body as Body;
    expect(
      table(body, 'by_day').rows.map((r) => [r.business_date, r.bookings_count]),
    ).toStrictEqual([
      ['2026-10-04', 1],
      ['2026-10-05', 5],
      ['2026-10-08', 1],
    ]);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ lists bookings without phone numbers', () => {
  it('Scenario: Bookings detail — 5 rows, BK5 first, totals from the items and the transport fee', async () => {
    const res = await get('E001', `?branch_id=${B3}&detail=bookings`);
    expect(res.status).toBe(200);
    const detail = (res.body as Body).detail;
    expect(detail?.key).toBe('bookings');
    expect(detail?.total_rows).toBe(5);
    expect(detail?.rows).toHaveLength(5);
    const first = detail?.rows[0];
    expect(first).toMatchObject({
      business_date: '2026-10-05',
      channel: 2,
      location_type: 2,
      status: BookingStatus.BOOKED,
      total: 10_000, // Haircut 8,000 + transport fee 2,000 (P3-RULE-05)
      cancelled_by_actor: null,
      reschedules: 1,
    });
    expect(nameOf(first?.booked_employee)).toBe('Ko Aung');
    const byTotal = detail?.rows.map((r) => r.total);
    expect(byTotal).toContain(10_000); // BK1 Haircut 10,000
    const cancelled = detail?.rows.find(
      (r) => r.status === BookingStatus.CANCELLED && r.cancelled_by_actor === 3,
    );
    expect(nameOf(cancelled?.cancel_reason)).toBe('Customer no-show');
  });

  it('no row, key or column holds a phone number or a customer member', async () => {
    const res = await get('E001', `?branch_id=${B3}&detail=bookings&limit=100`);
    const text = JSON.stringify(res.body);
    for (const phone of SCENARIO_PHONES) expect(text).not.toContain(phone);
    const keys = ((res.body as Body).detail?.columns ?? []).map((c) => c.key);
    expect(keys.filter((key) => /phone|customer/.test(key))).toStrictEqual([]);
    const rowKeys = new Set(((res.body as Body).detail?.rows ?? []).flatMap((r) => Object.keys(r)));
    expect([...rowKeys].filter((key) => /phone|customer/.test(key))).toStrictEqual([]);
  });

  it('sort=starts_at puts BK1 first; an unknown sort is 400 validation; paging keeps the total', async () => {
    const asc = (await get('E002', '?detail=bookings&sort=starts_at')).body as Body;
    expect(asc.detail?.rows[0]?.total).toBe(10_000);
    expect(asc.detail?.rows[0]?.business_date).toBe('2026-10-05');
    const bad = await get('E002', '?detail=bookings&sort=-total');
    expect([bad.status, bad.body.code]).toStrictEqual([400, 'validation']);
    const page1 = (await get('E002', '?detail=bookings&limit=2')).body as Body;
    expect([page1.detail?.rows.length, page1.detail?.total_rows]).toStrictEqual([2, 5]);
    const cursor = page1.detail?.next_cursor ?? '';
    const page2 = (await get('E002', `?detail=bookings&limit=2&cursor=${cursor}`)).body as Body;
    expect(page2.detail?.rows).toHaveLength(2);
  });

  it('no detail member without detail=bookings, and no breakdown holds a phone', async () => {
    const res = await get('E002');
    expect((res.body as Body).detail).toBeNull();
    for (const phone of SCENARIO_PHONES) expect(JSON.stringify(res.body)).not.toContain(phone);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ compares with the previous period', () => {
  it('Scenario: Today against yesterday — 5 against 1 is 400 %', async () => {
    const body = (await get('E002', '?compare=true')).body as Body;
    expect(metric(body, 'bookings_count')).toMatchObject({
      value: 5,
      comparison: { previous_value: 1, change_percent: 400 },
    });
  });

  it('a metric whose previous value is 0 has a null change', async () => {
    const body = (await get('E002', '?compare=true')).body as Body;
    expect(metric(body, 'no_show_count')?.comparison).toMatchObject({
      previous_value: 0,
      change_percent: null,
    });
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ reads the branches of the caller', () => {
  it('a Manager reads B3 only; naming B1 is 403 out_of_scope; a Barber without the code is 403 forbidden', async () => {
    const out = await get('E002', `?branch_id=${B1}`);
    expect([out.status, out.body.code]).toStrictEqual([403, 'out_of_scope']);
    const barber = await get('E004');
    expect([barber.status, barber.body.code]).toStrictEqual([403, 'forbidden']);
  });

  it('a B1 booking is counted for the company and for Ko Zaw, never for Ma Hnin', async () => {
    await bookingAt(t.prisma, {
      branch: B1,
      status: BookingStatus.BOOKED,
      startsAt: mmt('2026-10-05', '11:00'),
      employee: 'E006',
    });
    const hnin = (await get('E002')).body as Body;
    const zaw = (await get('E003')).body as Body;
    const admin = (await get('E001')).body as Body;
    expect([
      value(hnin, 'bookings_count'),
      value(zaw, 'bookings_count'),
      value(admin, 'bookings_count'),
    ]).toStrictEqual([5, 1, 6]);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ runs a fixed number of statements', () => {
  it('issues the same booking statements whatever the data, with and without a detail page', async () => {
    const run = async (person: FixturePerson, query: string) => {
      const { cookie } = await t.signIn(person);
      const sent = await statementsOf(() =>
        t.http.get(`/api/v1/reports/bookings-customers${query}`).set('Cookie', cookie),
      );
      return sent.filter((sql) => /FROM bookings|FROM audit_events/.test(sql)).length;
    };
    const small = await run('E002', '?detail=bookings&limit=1');
    const large = await run('E001', '?from=2026-10-01&to=2026-10-19&detail=bookings&limit=100');
    const empty = await run('E002', '?from=2026-01-01&to=2026-01-02&detail=bookings');
    expect(small).toBeGreaterThanOrEqual(5);
    expect(large).toBe(small);
    expect(empty).toBe(small);
    expect(await run('E002', '')).toBe(small - 2);
  });
});
