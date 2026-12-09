import { AttendanceExceptionType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { AttendanceLeaveReport } from '../src/modules/scheduling/index.js';
import { seedAttendanceScenario } from './builders/report-ops-attendance.js';
import { leaveRow } from './builders/leaves.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-reports-operations tasks 4.1 – 4.5 — report ⑧ Attendance & leave (P8.RPT.09 · P8-RULE-15 ⑧ · P5.ATR.08 / 09 ·
// P5-RULE-07 · D-LV-03 / 05 · D-ATT-06 · owner OP-S1 = A · OP7 ★): the month rows, the leave by type, the exceptions
// detail and `dayFigures`, on the attendance and leave rows of design.md "Scenario rows". Monday 05/Oct/2026 6:00 PM
// MMT; U Kyaw Zin is Admin, Ma Hnin Manager (B3), Ko Zaw Manager (B1), Ko Aung Barber (B3, E004), Ko Min Barber (B3, E005).
const { B1, B3 } = FIXTURE_IDS.branches;
const { E004, E005 } = FIXTURE_IDS.employees;
const NOW = new Date('2026-10-05T18:00:00+06:30');
let t: SeededApp;
let ids: Awaited<ReturnType<typeof seedAttendanceScenario>>['exceptions'];

beforeAll(async () => {
  t = await seededApp(NOW);
  ids = (await seedAttendanceScenario(t.prisma)).exceptions;
}, 90_000);
afterAll(() => t.close());

const get = async (person: FixturePerson, query = '') => {
  const { cookie } = await t.signIn(person);
  return t.http.get(`/api/v1/reports/attendance-leave${query}`).set('Cookie', cookie);
};

interface Table {
  key: string;
  columns: { key: string }[];
  rows: Record<string, unknown>[];
  next_cursor: string | null;
}
interface Body {
  summary: { key: string; value: number | null }[];
  breakdowns: Table[];
  detail: Table | null;
  notes: { code: string }[];
}
const table = (body: Body, key: string): Table => {
  const found = body.breakdowns.find((candidate) => candidate.key === key);
  if (found === undefined) throw new Error(`no breakdown ${key}`);
  return found;
};
const value = (body: Body, key: string) => body.summary.find((entry) => entry.key === key)?.value;
const rowOf = (body: Body, employee: string) =>
  table(body, 'by_employee_month').rows.find(
    (row) => (row.employee as { id: string }).id === employee,
  );

describe('add-reports-operations · reports-dashboards · Report ⑧ counts attendance per employee and month (4.1)', () => {
  it('B3, October to date: Ko Min and Ko Aung rows and the summary 2 / 27 / 1 / 0 / 1 / 1 / 4', async () => {
    const res = await get('E002');
    expect(res.status).toBe(200);
    const body = res.body as Body;
    expect(rowOf(body, E005)).toMatchObject({
      month: '2026-10',
      scheduled_days: 4,
      present_days: 2,
      late_count: 1,
      late_minutes: 15,
      absent_days: 1,
      incomplete_count: 1,
      manual_entries_count: 1,
      voided_count: 0,
      exceptions_open: 3,
      exceptions_excused: 1,
    });
    expect(rowOf(body, E004)).toMatchObject({
      scheduled_days: 3,
      present_days: 3,
      late_count: 1,
      late_minutes: 12,
      exceptions_open: 1,
    });
    expect(
      [
        'late_count',
        'late_minutes',
        'absent_days',
        'early_leave_count',
        'incomplete_count',
        'manual_entries_count',
        'open_exceptions_count',
      ].map((key) => value(body, key)),
    ).toStrictEqual([2, 27, 1, 0, 1, 1, 4]);
  });

  it('Another branch’s attendance stays out: Ko Zaw (B1) gets no row of Ko Aung or Ko Min', async () => {
    const body = (await get('E003', '?from=2026-10-01&to=2026-10-05')).body as Body;
    expect(table(body, 'by_employee_month').rows).toStrictEqual([]);
    expect(table(body, 'leave_by_type').rows).toStrictEqual([]);
    expect(value(body, 'late_count')).toBe(0);
  });

  it('Employee filter: only Ko Aung’s October row and late_minutes 12', async () => {
    const body = (await get('E002', `?employee_id=${E004}`)).body as Body;
    const rows = table(body, 'by_employee_month').rows;
    expect(rows.map((row) => (row.employee as { id: string }).id)).toStrictEqual([E004]);
    expect(value(body, 'late_minutes')).toBe(12);
  });

  it('⑧’s October row equals P5.ATR.08 for the same employees (risk R3)', async () => {
    const body = (await get('E002')).body as Body;
    const { cookie } = await t.signIn('E002');
    const month = await t.http
      .get('/api/v1/attendance/summary?month=2026-10')
      .set('Cookie', cookie);
    expect(month.status).toBe(200);
    for (const item of month.body.items as {
      employee: { id: string };
      scheduled_days: number;
      present_days: number;
      late_count: number;
      late_minutes: number;
      absent_days: number;
      incomplete_count: number;
      manual_count: number;
    }[]) {
      expect(rowOf(body, item.employee.id)).toMatchObject({
        scheduled_days: item.scheduled_days,
        present_days: item.present_days,
        late_count: item.late_count,
        late_minutes: item.late_minutes,
        absent_days: item.absent_days,
        incomplete_count: item.incomplete_count,
        manual_entries_count: item.manual_count,
      });
    }
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑧ shows leave taken by type (4.3 · OP7 ★ · owner OP-S1 = A)', () => {
  it('B3, October to date: Paid approved 1.5 with 1 half day, Sick pending 1, 08/Oct not counted, leave_days 1.5', async () => {
    const body = (await get('E002')).body as Body;
    const rows = table(body, 'leave_by_type').rows;
    expect(rows).toHaveLength(2);
    const byName = (name: string) =>
      rows.find((row) => (row.leave_type as { name_en: string | null }).name_en === name);
    expect(byName('Paid leave')).toMatchObject({
      approved_days: 1.5,
      pending_days: 0,
      half_days: 1,
    });
    expect(byName('Sick leave')).toMatchObject({ approved_days: 0, pending_days: 1, half_days: 0 });
    expect(value(body, 'leave_days')).toBe(1.5);
  });

  it('a CANCELLED and a REJECTED leave are not counted, and a leave of an employee assigned to B3 and B1 counts once', async () => {
    await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-03', status: 0 });
    await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-04', status: 3 });
    await t.prisma.employee_branches.create({
      data: {
        id: crypto.randomUUID(),
        employee_id: E004,
        branch_id: B1,
        effective_from: new Date('2026-01-01T00:00:00Z'),
      },
    });
    const body = (await get('E001', '?from=2026-10-01&to=2026-10-05')).body as Body;
    expect(value(body, 'leave_days')).toBe(1.5);
    const paid = table(body, 'leave_by_type').rows.find(
      (row) => (row.leave_type as { name_en: string | null }).name_en === 'Paid leave',
    );
    expect(paid).toMatchObject({ approved_days: 1.5, half_days: 1 });
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑧ lists the exceptions (4.4)', () => {
  it('B3: 5 rows, newest first (business date, then id), with no pay or coordinate column', async () => {
    const body = (await get('E002', '?detail=exceptions')).body as Body;
    const detail = body.detail;
    expect(detail?.rows).toHaveLength(5);
    const dates = detail?.rows.map((row) => row.business_date);
    expect(dates).toStrictEqual([
      '2026-10-05',
      '2026-10-03',
      '2026-10-03',
      '2026-10-02',
      '2026-10-01',
    ]);
    expect(detail?.rows[0]).toMatchObject({ exception_type: 1, minutes: 15, status: 1 });
    const oldest = detail?.rows[4];
    expect(oldest).toMatchObject({
      exception_type: 3,
      status: 2,
      resolution_reason: 'Family emergency',
    });
    expect(oldest?.resolved_by).not.toBeNull();
    const keys = detail?.columns.map((column) => column.key) ?? [];
    expect(
      keys.filter((key) => /salary|pay|commission|latitude|longitude|phone|distance/.test(key)),
    ).toStrictEqual([]);
    expect(Object.values(ids)).toHaveLength(5);
  });

  it('Sort is refused: sort=-minutes answers 400 validation', async () => {
    const res = await get('E002', '?detail=exceptions&sort=-minutes');
    expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑧ gives one day’s figures (4.5 · P8-RULE-16 · P5.ATR.09)', () => {
  it('B3 on 05/Oct: scheduled 2, present 2, late 1, absent 0, on leave 0 — the same employees as P5.ATR.09 today', async () => {
    const runner = t.app.get(TransactionRunner);
    const report = t.app.get(AttendanceLeaveReport);
    const figures = await runner.run((tx) =>
      report.dayFigures(tx, { scope: { branch_ids: [B3] }, date: '2026-10-05' }),
    );
    expect(figures).toStrictEqual({
      scheduled_count: 2,
      present_count: 2,
      late_count: 1,
      absent_count: 0,
      on_leave_count: 0,
    });
    const { cookie } = await t.signIn('E002');
    const today = await t.http
      .get(`/api/v1/attendance/today?branch_id=${B3}`)
      .set('Cookie', cookie);
    const items = today.body.items as {
      state: string;
      blocks: unknown[];
      record: unknown;
      open_exceptions: { exception_type: number }[];
    }[];
    expect({
      scheduled_count: items.filter((item) => item.blocks.length > 0).length,
      present_count: items.filter((item) => item.record !== null).length,
      late_count: items.filter((item) =>
        item.open_exceptions.some((e) => e.exception_type === AttendanceExceptionType.LATE),
      ).length,
      absent_count: items.filter((item) => item.state === 'absent').length,
      on_leave_count: items.filter((item) => item.state === 'on_leave').length,
    }).toStrictEqual(figures);
  });

  it('counts an approved leave covering the date, whatever its portion (Ko Aung, 02/Oct MORNING)', async () => {
    const runner = t.app.get(TransactionRunner);
    const report = t.app.get(AttendanceLeaveReport);
    const figures = await runner.run((tx) =>
      report.dayFigures(tx, { scope: { branch_ids: [B3] }, date: '2026-10-02' }),
    );
    expect(figures).toMatchObject({
      scheduled_count: 2,
      present_count: 1,
      absent_count: 1,
      on_leave_count: 1,
    });
  });
});

describe('add-reports-operations · reports-dashboards · Report ⑧ — contract and cost (P8.RPT.09 · CG-DB-09)', () => {
  it('compare is refused with 400 and a future `to` with 422; a Barber is 403; Ma Hnin may not name B1', async () => {
    const compare = await get('E002', '?compare=true');
    expect([compare.status, compare.body.code]).toStrictEqual([400, 'validation']);
    const future = await get('E002', '?from=2026-10-01&to=2026-11-06');
    expect([future.status, future.body.code]).toStrictEqual([422, 'date_in_future']);
    const barber = await get('E004');
    expect([barber.status, barber.body.code]).toStrictEqual([403, 'forbidden']);
    const other = await get('E002', `?branch_id=${B1}`);
    expect([other.status, other.body.code]).toStrictEqual([403, 'out_of_scope']);
  });

  it('the catalogue lists ⑧ as number 8 on Today, monthly, with the exceptions detail', async () => {
    const { cookie } = await t.signIn('E002');
    const res = await t.http.get('/api/v1/reports').set('Cookie', cookie);
    expect(
      res.body.items.find((item: { key: string }) => item.key === 'attendance_leave'),
    ).toMatchObject({
      key: 'attendance_leave',
      number: 8,
      path: '/reports/attendance-leave',
      code: 'report_attendance_leave.view',
      level: 'branch',
      default_preset: 'today',
      filters: ['employee_id'],
      details: ['exceptions'],
    });
  });

  it('issues the same number of attendance statements whatever the data: B3 and the company, with and without a detail page', async () => {
    const run = async (person: FixturePerson, query: string) => {
      const { cookie } = await t.signIn(person);
      const sent = await statementsOf(() =>
        t.http.get(`/api/v1/reports/attendance-leave${query}`).set('Cookie', cookie),
      );
      return sent.filter((sql) => /attendance_|schedule_shifts|leaves/.test(sql)).length;
    };
    const b3 = await run('E002', '?from=2026-10-01&to=2026-10-05');
    const company = await run('E001', '?from=2026-10-01&to=2026-10-05');
    expect(b3).toBeGreaterThan(5);
    expect(company).toBe(b3);
    const withDetail = await run(
      'E002',
      '?from=2026-10-01&to=2026-10-05&detail=exceptions&limit=1',
    );
    expect(withDetail - b3).toBe(2);
  });
});
