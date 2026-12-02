import {
  ScopeType,
  attendanceLeaveQuerySchema,
  bookingsCustomersQuerySchema,
  commissionPayrollQuerySchema,
  type Metric,
  type ReportCommonQuery,
} from '@point/shared';
import type { z } from 'zod';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type ReportDefinition, ReportRegistry } from '../src/modules/platform/index.js';
import { assignRole } from './helpers/roles.js';
import { storeSetting } from './helpers/settings.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-reports-operations tasks 1.4 – 1.6 — spec "Report ⑦ answers only a company-scope holder", "The catalogue adds
// reports ⑦ – ⑩ with their presets and options", "Reports ⑦ and ⑧ snap to whole months" and "Report ⑨ may look
// ahead up to the booking window" (P8-RULE-14 · P5-RULE-01 · P8.RPT.01 · P8.RPT.08 – .10 · D-BKG-06 · owner C1).
// Part A has no ⑦ – ⑨ report of its own: each is registered here as a probe (a counted `run`, so "nothing is read on
// a refusal" is a fact), and the part that builds the real report removes its probe. ⑩ is the real one (part B).
// Monday 05/Oct/2026 6:00 PM MMT; U Kyaw Zin is Admin, Ma Hnin Manager (B3), Ko Zaw Manager (B1), Ko Aung Barber (B3).
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const { E004 } = FIXTURE_IDS.employees;
const now = new Date('2026-10-05T18:00:00+06:30');
let t: SeededApp;
const runs = { commission_payroll: 0, attendance_leave: 0, bookings_customers: 0 };

const probe = <Q extends ReportCommonQuery>(
  querySchema: z.ZodType<Q>,
  spec: Pick<
    ReportDefinition<Q>,
    'key' | 'number' | 'code' | 'level' | 'monthly' | 'details' | 'filters'
  > &
    Partial<Pick<ReportDefinition<Q>, 'defaultPreset' | 'futureDays'>>,
): ReportDefinition<Q> => {
  const key = spec.key as keyof typeof runs;
  const summary = async (): Promise<readonly Metric[]> => [
    { key: 'probe', value: 1, unit: 'count', comparison: null },
  ];
  return {
    ...spec,
    compare: false,
    defaultDetail: null,
    querySchema,
    summary,
    async run() {
      runs[key] += 1;
      return { summary: await summary(), breakdowns: [], detail: null, flags: [], notes: [] };
    },
  };
};

beforeAll(async () => {
  t = await seededApp(now);
  const registry = t.app.get(ReportRegistry);
  registry.register(
    probe(commissionPayrollQuerySchema, {
      key: 'commission_payroll',
      number: 7,
      code: 'report_commission_payroll.view',
      level: 'private',
      monthly: true,
      filters: ['employee_id'],
      details: ['by_employee_month', 'receivables'],
    }),
  );
  registry.register(
    probe(attendanceLeaveQuerySchema, {
      key: 'attendance_leave',
      number: 8,
      code: 'report_attendance_leave.view',
      level: 'branch',
      monthly: true,
      defaultPreset: 'today',
      filters: ['employee_id'],
      details: ['exceptions'],
    }),
  );
  registry.register(
    probe(bookingsCustomersQuerySchema, {
      key: 'bookings_customers',
      number: 9,
      code: 'report_bookings_customers.view',
      level: 'branch',
      monthly: false,
      defaultPreset: 'today',
      filters: ['channel', 'booked_employee_id', 'location_type'],
      details: ['bookings'],
      futureDays: async (settings) =>
        (await settings.effective(['booking.advance_window_days']))['booking.advance_window_days'],
    }),
  );
  // The B3 test user of the spec: Ko Aung holds the private code at branch scope only.
  await assignRole(t.prisma, {
    name: 'Private report at B3',
    employeeId: E004,
    codes: ['report_commission_payroll.view'],
    scope: ScopeType.BRANCHES,
    branchIds: [B3],
  });
}, 60_000);
afterAll(() => t.close());

const get = async (person: FixturePerson, path: string) => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports${path}`).set('Cookie', cookie);
};

describe('add-reports-operations · reports-dashboards · Report ⑦ answers only a company-scope holder', () => {
  const P7 = '/commission-payroll?from=2026-09-01&to=2026-10-05';

  it('Scenario: Manager without the code — 403 forbidden with context.required, nothing read', async () => {
    const before = runs.commission_payroll;
    const res = await get('E002', P7);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      code: 'forbidden',
      context: { required: 'report_commission_payroll.view' },
    });
    expect(runs.commission_payroll).toBe(before);
  });

  it('Scenario: A branch-scope grant of the private code — 403 company_scope_required, with and without branch_id', async () => {
    const before = runs.commission_payroll;
    for (const path of [`${P7}&branch_id=${B3}`, P7, `${P7}&branch_id=${B1}`]) {
      const res = await get('E004', path);
      expect([res.status, res.body.code], path).toStrictEqual([403, 'company_scope_required']);
    }
    expect(runs.commission_payroll).toBe(before);
  });

  it('Scenario: Admin — 200 with the company scope of every branch', async () => {
    const res = await get('E001', P7);
    expect(res.status).toBe(200);
    expect(res.body.scope.level).toBe('company');
    expect([...(res.body.scope.branch_ids as string[])].sort()).toStrictEqual([B1, B2, B3].sort());
  });

  it('a company-scope holder may name a branch: the scope stays the whole company', async () => {
    const res = await get('E001', `${P7}&branch_id=${B1}`);
    expect(res.status).toBe(200);
    expect(res.body.scope.level).toBe('company');
    expect(res.body.scope.branch_ids).toHaveLength(3);
  });

  it('a Barber without any report code is 403 forbidden on ⑧ ⑨ ⑩ too', async () => {
    for (const path of ['/attendance-leave', '/bookings-customers', '/stock']) {
      const res = await get('E005', path);
      expect([res.status, res.body.code], path).toStrictEqual([403, 'forbidden']);
    }
  });
});

describe('add-reports-operations · reports-dashboards · The catalogue adds reports ⑦ – ⑩ with their presets and options', () => {
  const operations = async (person: FixturePerson) => {
    const res = await get(person, '');
    expect(res.status).toBe(200);
    return (res.body.items as { number: number }[]).filter((item) => item.number >= 7);
  };

  it("Scenario: Admin's catalogue lists ⑦ – ⑩ with their paths, levels, presets and details", async () => {
    expect(await operations('E001')).toStrictEqual([
      {
        key: 'commission_payroll',
        number: 7,
        path: '/reports/commission-payroll',
        code: 'report_commission_payroll.view',
        level: 'private',
        default_preset: 'this_month',
        filters: ['employee_id'],
        details: ['by_employee_month', 'receivables'],
        // `data.export` arrives with add-data-export (row 68): no one holds it yet, Admin included.
        export_allowed: false,
      },
      expect.objectContaining({
        key: 'attendance_leave',
        number: 8,
        path: '/reports/attendance-leave',
        level: 'branch',
        default_preset: 'today',
        details: ['exceptions'],
      }),
      expect.objectContaining({
        key: 'bookings_customers',
        number: 9,
        path: '/reports/bookings-customers',
        level: 'branch',
        default_preset: 'today',
        details: ['bookings'],
      }),
      expect.objectContaining({
        key: 'stock',
        number: 10,
        path: '/reports/stock',
        code: 'report_stock.view',
        level: 'branch',
        default_preset: 'today',
        details: ['movements'],
      }),
    ]);
  });

  it("Scenario: Manager's catalogue has 8, 9 and 10 and not 7", async () => {
    expect((await operations('E002')).map((item) => item.number)).toStrictEqual([8, 9, 10]);
  });

  it('Scenario: A branch-scope holder of ⑦ does not see it', async () => {
    const items = await operations('E004');
    expect(items.map((item) => item.number)).not.toContain(7);
    expect(items.some((item) => (item as { key?: string }).key === 'commission_payroll')).toBe(
      false,
    );
  });

  it("Scenario: Ko Aung's catalogue of ⑧ – ⑩ is empty", async () => {
    expect(await operations('E005')).toStrictEqual([]);
  });
});

describe('add-reports-operations · reports-dashboards · Reports ⑦ and ⑧ snap to whole months', () => {
  it('Scenario: Default period of ⑧ — Today snaps to 01/Oct – 31/Oct', async () => {
    const res = await get('E002', '/attendance-leave');
    expect(res.status).toBe(200);
    expect(res.body.period).toStrictEqual({ from: '2026-10-01', to: '2026-10-31' });
  });

  it('Scenario: Two months of ⑦', async () => {
    const res = await get('E001', '/commission-payroll?from=2026-09-15&to=2026-10-05');
    expect(res.body.period).toStrictEqual({ from: '2026-09-01', to: '2026-10-31' });
  });

  it('Scenario: Thirteen months of ⑧ — 422 range_too_long with max_days 366', async () => {
    const res = await get('E001', '/attendance-leave?from=2025-10-01&to=2026-10-05');
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'range_too_long', context: { max_days: 366 } });
  });

  it('⑦ refuses a `to` after today before it snaps', async () => {
    const res = await get('E001', '/commission-payroll?from=2026-10-01&to=2026-10-06');
    expect([res.status, res.body.code]).toStrictEqual([422, 'date_in_future']);
  });

  it('⑦ and ⑧ refuse compare and sort with 400 validation', async () => {
    for (const path of [
      '/commission-payroll?compare=true',
      '/commission-payroll?sort=-month',
      '/attendance-leave?compare=false',
      '/attendance-leave?detail=exceptions&sort=-minutes',
    ]) {
      const res = await get('E001', path);
      expect([res.status, res.body.code], path).toStrictEqual([400, 'validation']);
    }
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑨ may look ahead up to the booking window', () => {
  it('Scenario: Inside the window — today + 14 is 200', async () => {
    const res = await get('E002', '/bookings-customers?from=2026-10-05&to=2026-10-19');
    expect(res.status).toBe(200);
    expect(res.body.period).toStrictEqual({ from: '2026-10-05', to: '2026-10-19' });
  });

  it('Scenario: One day beyond the window — 422 date_in_future', async () => {
    const res = await get('E002', '/bookings-customers?from=2026-10-05&to=2026-10-20');
    expect([res.status, res.body.code]).toStrictEqual([422, 'date_in_future']);
  });

  it('opens on Today', async () => {
    const res = await get('E002', '/bookings-customers');
    expect(res.body.period).toStrictEqual({ from: '2026-10-05', to: '2026-10-05' });
  });

  it('the 366-date limit still applies to the looked-ahead range', async () => {
    const res = await get('E002', '/bookings-customers?from=2025-10-18&to=2026-10-19');
    expect([res.status, res.body.code]).toStrictEqual([422, 'range_too_long']);
  });

  it('reads the window at the request: a company setting of 7 days moves the edge', async () => {
    await storeSetting(t, 'booking.advance_window_days', 7);
    const inside = await get('E002', '/bookings-customers?from=2026-10-05&to=2026-10-12');
    const beyond = await get('E002', '/bookings-customers?from=2026-10-05&to=2026-10-13');
    expect([inside.status, beyond.status, beyond.body.code]).toStrictEqual([
      200,
      422,
      'date_in_future',
    ]);
  });
});
