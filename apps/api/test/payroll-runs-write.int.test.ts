import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildAssignment, buildCommissionPlan, buildFinalizedRun } from './builders/commission.js';
import { buildEntryRows } from './builders/payroll-run-rows.js';
import { payrollRunsHttp, type PayrollRunsHttp } from './helpers/payroll-runs-http.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-payroll-runs tasks 2.3 – 2.6 — create, list, detail and cancel (spec "A run is created for a period…",
// "Periods of non-cancelled runs never overlap…", "Runs are listed newest period first…", "Run detail carries
// totals…", "A DRAFT or CALCULATED run is cancelled…"). Monday 05/Oct/2026 10:00 AM; U Kyaw Zin is the Admin.
const { E006 } = FIXTURE_IDS.employees;

let s: SeededApp;
let api: PayrollRunsHttp;

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  api = payrollRunsHttp(s);
  await assignRole(s.prisma, {
    name: 'Payroll viewer',
    employeeId: E006,
    codes: ['payroll.view'],
    scope: ScopeType.COMPANY,
  });
});
afterAll(() => s.close());

beforeEach(async () => {
  await storeSetting(s, 'payroll.period_type', 1);
  // hard-delete: CG-TEST-09 — clears the test tables before each case, child rows first
  await s.prisma.payroll_lines.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case, child rows first
  await s.prisma.payroll_attendance_items.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case, child rows first
  await s.prisma.commission_result_lines.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case, child rows first
  await s.prisma.commission_results.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case, child rows first
  await s.prisma.payroll_entries.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case, child rows first
  await s.prisma.payroll_runs.deleteMany();
});

const create = (body: object, who: 'E001' | 'E006' = 'E001') => api.post(who, '', body);
const month = (start: string, end: string, type?: number) => ({
  ...(type === undefined ? {} : { period_type: type }),
  period_start: start,
  period_end: end,
});
const SEPTEMBER = month('2026-09-01', '2026-09-30');

describe('create (spec "A run is created for a period that fits its type")', () => {
  it('a calendar month: 201, DRAFT, created by the caller, no warning', async () => {
    const res = await create(SEPTEMBER);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      period_type: 1,
      status: 1,
      period_start: '2026-09-01',
      period_end: '2026-09-30',
      rules_snapshot: null,
      warnings: [],
      created_by: { user_id: FIXTURE_IDS.users.E001 },
    });
  });

  it('not a whole month: 422 period_invalid', async () => {
    for (const body of [
      month('2026-09-01', '2026-09-29', 1),
      month('2026-09-02', '2026-10-01', 1),
    ]) {
      const res = await create(body);
      expect([res.status, res.body.code]).toStrictEqual([422, 'period_invalid']);
    }
  });

  it('February of a leap year and of a normal year are 201; 2027-02-29 is 400 validation', async () => {
    expect((await create(month('2028-02-01', '2028-02-29', 1))).status).toBe(201);
    expect((await create(month('2027-02-01', '2027-02-28', 1))).status).toBe(201);
    const bad = await create(month('2027-02-01', '2027-02-29', 1));
    expect([bad.status, bad.body.code]).toStrictEqual([400, 'validation']);
  });

  it.each([
    [2, '2026-10-05', '2026-10-11', 201],
    [2, '2026-10-05', '2026-10-12', 422],
    [3, '2026-10-05', '2026-10-18', 201],
    [4, '2026-10-01', '2026-10-31', 201],
    [4, '2026-10-01', '2026-11-01', 422],
  ])(
    'type %i, %s – %s → %i (each after the previous run was cancelled)',
    async (type, start, end, want) => {
      const res = await create(month(start, end, type));
      expect(res.status).toBe(want);
      if (res.status === 201)
        expect((await api.post('E001', `/${res.body.id}/cancel`, { reason: 'next' })).status).toBe(
          200,
        );
      else expect(res.body.code).toBe('period_invalid');
    },
  );

  it('the type comes from the setting when the body has none', async () => {
    await storeSetting(s, 'payroll.period_type', 2);
    const weekly = await create(month('2026-10-05', '2026-10-11'));
    expect([weekly.status, weekly.body.period_type]).toStrictEqual([201, 2]);
    await api.post('E001', `/${weekly.body.id}/cancel`, { reason: 'next' });
    await storeSetting(s, 'payroll.period_type', 1);
    const monthly = await create(month('2026-10-05', '2026-10-11'));
    expect([monthly.status, monthly.body.code]).toStrictEqual([422, 'period_invalid']);
  });

  it('reverse dates are 422 period_invalid; an unknown type is 400 validation', async () => {
    const reverse = await create(month('2026-09-30', '2026-09-01'));
    expect([reverse.status, reverse.body.code]).toStrictEqual([422, 'period_invalid']);
    const unknown = await create(month('2026-09-01', '2026-09-30', 7));
    expect([unknown.status, unknown.body.code]).toStrictEqual([400, 'validation']);
  });
});

describe('overlap and gap (spec "Periods of non-cancelled runs never overlap…")', () => {
  it('an overlap with a DRAFT run is 409 period_overlap with the run id and writes no row', async () => {
    const first = await create(SEPTEMBER);
    const res = await create(month('2026-09-15', '2026-09-21', 2));
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      409,
      'period_overlap',
      { run_id: first.body.id },
    ]);
    expect(await s.prisma.payroll_runs.count()).toBe(1);
  });

  it('a cancelled run frees its period', async () => {
    const first = await create(SEPTEMBER);
    await api.post('E001', `/${first.body.id}/cancel`, { reason: 'Wrong period' });
    const again = await create(SEPTEMBER);
    expect(again.status).toBe(201);
    expect(again.body.id).not.toBe(first.body.id);
  });

  it('two parallel submits: one 201, one 409, one run', async () => {
    const October = month('2026-10-01', '2026-10-31');
    const answers = await Promise.all([create(October), create(October)]);
    expect(answers.map((res) => res.status).sort()).toStrictEqual([201, 409]);
    expect(await s.prisma.payroll_runs.count()).toBe(1);
  });

  it('a skipped month gives period_gap; the first run and the next month give none', async () => {
    expect((await create(SEPTEMBER)).body.warnings).toStrictEqual([]);
    expect((await create(month('2026-10-01', '2026-10-31'))).body.warnings).toStrictEqual([]);
    const skipped = await create(month('2026-12-01', '2026-12-31'));
    expect(skipped.body.warnings).toStrictEqual([
      { code: 'period_gap', params: { from: '2026-11-01', to: '2026-11-30' } },
    ]);
  });
});

describe('list (spec "Runs are listed newest period first…")', () => {
  it('newest first; the filters; the page size and the cursor', async () => {
    const september = (await create(SEPTEMBER)).body.id as string;
    const october = (await create(month('2026-10-01', '2026-10-31'))).body.id as string;
    const idsOf = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);
    expect(idsOf(await api.get('E001'))).toStrictEqual([october, september]);

    await api.post('E001', `/${september}/cancel`, { reason: 'Test' });
    expect(idsOf(await api.get('E001', '?status=1&status=2'))).toStrictEqual([october]);
    expect(idsOf(await api.get('E001', '?from=2026-10-01'))).toStrictEqual([october]);
    expect(idsOf(await api.get('E001', '?to=2026-09-30'))).toStrictEqual([september]);

    expect((await api.get('E001', '?limit=101')).body.code).toBe('validation');
    const page = await api.get('E001', '?limit=1');
    expect([idsOf(page), page.body.next_cursor]).toStrictEqual([[october], expect.any(String)]);
    const rest = await api.get('E001', `?limit=1&cursor=${page.body.next_cursor}`);
    expect([idsOf(rest), rest.body.next_cursor]).toStrictEqual([[september], null]);
  });

  it('the list item carries the totals of the entries (a run with none reads zero)', async () => {
    const run = await buildFinalizedRun(s.prisma, { status: 2 });
    await buildEntryRows(s.prisma, { run, employee: 'E004', basic: 250_000, commission: 4_800 });
    await buildEntryRows(s.prisma, { run, employee: 'E005', basic: 300_000, commission: 4_050 });
    const [item] = (await api.get('E001')).body.items;
    expect(item.totals).toStrictEqual({
      employees: 2,
      basic_amount: 550_000,
      commission_amount: 8_850,
      gross_amount: 558_850,
      deduction_amount: 0,
      net_amount: 558_850,
    });
  });
});

describe('detail (spec "Run detail carries totals, snapshot, live warnings and the actions allowed now")', () => {
  it('a DRAFT run for the Admin: calculate and cancel only, no entries, no snapshot', async () => {
    const run = (await create(SEPTEMBER)).body.id;
    const res = await api.get('E001', `/${run}`);
    expect(res.status).toBe(200);
    expect(res.body.actions).toStrictEqual({
      calculate: true,
      finalize: false,
      publish: false,
      mark_paid: false,
      reopen: false,
      cancel: true,
    });
    expect([res.body.totals.employees, res.body.rules_snapshot]).toStrictEqual([0, null]);
  });

  it('a viewer sees every action false', async () => {
    const run = (await create(SEPTEMBER)).body.id;
    const res = await api.get('E006', `/${run}`);
    expect(Object.values(res.body.actions)).toStrictEqual([
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it('a FINALIZED run: calculate and cancel are false', async () => {
    const run = await buildFinalizedRun(s.prisma, { status: 3 });
    const res = await api.get('E001', `/${run}`);
    expect([res.body.actions.calculate, res.body.actions.cancel]).toStrictEqual([false, false]);
  });

  it('an unknown id and a value that is no id are 404 not_found', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000999', 'nonsense']) {
      const res = await api.get('E001', `/${id}`);
      expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
    }
  });
});

describe('cancel (spec "A DRAFT or CALCULATED run is cancelled with a reason…", owner RN6 = A)', () => {
  it('a CALCULATED run: status 0, cancelled_at set, the derived rows gone, the audit row holds them and the reason', async () => {
    const run = await buildFinalizedRun(s.prisma, { status: 2 });
    const plan = await buildCommissionPlan(s.prisma, {});
    const assignment = await buildAssignment(s.prisma, {
      employee: 'E004',
      plan: plan.planId,
      from: '2026-09-01',
    });
    await buildEntryRows(s.prisma, {
      run,
      employee: 'E004',
      basic: 250_000,
      commission: 4_800,
      assignment,
    });
    const res = await api.post('E001', `/${run}/cancel`, { reason: 'Wrong period' });
    expect([res.status, res.body.status]).toStrictEqual([200, 0]);
    expect(res.body.cancelled_at).toEqual(expect.any(String));

    const counts = await Promise.all([
      s.prisma.payroll_entries.count({ where: { payroll_run_id: run } }),
      s.prisma.payroll_lines.count(),
      s.prisma.payroll_attendance_items.count(),
      s.prisma.commission_results.count({ where: { payroll_run_id: run } }),
      s.prisma.commission_result_lines.count(),
    ]);
    expect(counts).toStrictEqual([0, 0, 0, 0, 0]);

    const audit = await s.prisma.audit_events.findFirstOrThrow({
      where: { action: 'payroll.cancel', entity_id: run },
    });
    expect(audit.reason).toBe('Wrong period');
    const before = audit.before_data as Record<string, unknown[]>;
    expect(
      [
        before.entries,
        before.lines,
        before.attendance_items,
        before.commission_results,
        before.commission_result_lines,
      ].map((rows) => rows?.length),
    ).toStrictEqual([1, 2, 1, 1, 1]);
  });

  it('a reason that is missing or blank is 400 reason_required and the run is unchanged', async () => {
    const run = (await create(SEPTEMBER)).body.id;
    for (const body of [{}, { reason: '  ' }]) {
      const res = await api.post('E001', `/${run}/cancel`, body);
      expect([res.status, res.body.code]).toStrictEqual([400, 'reason_required']);
    }
    expect((await s.prisma.payroll_runs.findUniqueOrThrow({ where: { id: run } })).status).toBe(1);
  });

  it('FINALIZED, PUBLISHED and PAID runs are 409 invalid_transition with their status', async () => {
    for (const status of [3, 4, 5] as const) {
      const run = await buildFinalizedRun(s.prisma, {
        status,
        start: `2026-0${status}-01`,
        end: `2026-0${status}-28`,
      });
      const res = await api.post('E001', `/${run}/cancel`, { reason: 'Test' });
      expect([res.status, res.body.code, res.body.context]).toStrictEqual([
        409,
        'invalid_transition',
        { status },
      ]);
    }
  });

  it('a repeat is 200, cancelled_at unchanged and no new audit row', async () => {
    const run = (await create(SEPTEMBER)).body.id as string;
    const first = await api.post('E001', `/${run}/cancel`, { reason: 'Test' });
    const second = await api.post('E001', `/${run}/cancel`, { reason: 'Again' });
    expect([second.status, second.body.cancelled_at]).toStrictEqual([200, first.body.cancelled_at]);
    expect(
      await s.prisma.audit_events.count({ where: { action: 'payroll.cancel', entity_id: run } }),
    ).toBe(1);
  });

  it('the period is free again after a cancel', async () => {
    const run = (await create(SEPTEMBER)).body.id;
    await api.post('E001', `/${run}/cancel`, { reason: 'Test' });
    expect((await create(SEPTEMBER)).status).toBe(201);
  });

  it('an unknown run is 404 not_found', async () => {
    const res = await api.post('E001', '/00000000-0000-4000-8000-000000000999/cancel', {
      reason: 'Test',
    });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});
