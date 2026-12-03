import { randomUUID } from 'node:crypto';

import { PayrollRunStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ROSTER_NOW,
  type RosterHttp,
  dayOf,
  rosterHttp,
  stampOf,
} from './helpers/schedule-roster.js';
import { generateUnit, insertShift } from './helpers/schedule-shifts.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-roster task 3.3 (tests first) — the guards of the single-day writes (D-PLT-15 · owners RS1 ·
// RS2 · C11 · P2-RULE-07 · P5-RULE-10): the date window, `self_action`, and the finalized payroll period.
// Ma Hnin (Manager, B3) writes Ma Thida's shifts (Ma Thida: B3, no pattern); clock Monday 05/Oct/2026 11:00 AM.
const { B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;
const U = FIXTURE_IDS.users;

let s: SeededApp;
let api: RosterHttp;
const only = <T>(rows: readonly T[]): T => {
  const [row] = rows;
  if (row === undefined) throw new Error('expected one row');
  return row;
};
const thida = (date: string) => ({
  employee_id: E.E008,
  branch_id: B3,
  shift_date: date,
  start_time: '10:00',
  end_time: '16:00',
});

beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  await generateUnit(s, E.E002);
});
afterAll(() => s.close());

describe('add-schedule-roster · scheduling · Single-day writes stay inside the shift date window', () => {
  it('Scenario: Seven days back — 28/Sep answers 201, 27/Sep 422 outside_window with the window', async () => {
    const first = await api.create('E002', thida('2026-09-28'));
    const second = await api.create('E002', thida('2026-09-27'));
    expect([first.status, second.status, second.body.code, second.body.context]).toStrictEqual([
      201,
      422,
      'outside_window',
      { from: '2026-09-28', to: '2026-10-26' },
    ]);
    expect(await dayOf(s, E.E008, '2026-09-27')).toStrictEqual([]);
  });

  it('Scenario: The last date ahead — 26/Oct answers 201 (05 + 14 + 7), 27/Oct 422 outside_window', async () => {
    const first = await api.create('E002', thida('2026-10-26'));
    const second = await api.create('E002', thida('2026-10-27'));
    expect([first.status, second.status, second.body.code]).toStrictEqual([
      201,
      422,
      'outside_window',
    ]);
  });

  it('Scenario: Editing an old shift — Ko Min’s shift of 26/Sep: 422 outside_window and the shift is unchanged', async () => {
    const id = await insertShift(s, {
      employee_id: E.E005,
      branch_id: B3,
      date: '2026-09-26',
      start: '10:00',
      end: '20:00',
      source: 1,
    });
    const row = only(await dayOf(s, E.E005, '2026-09-26'));
    const edited = await api.update('E002', id, {
      end_time: '18:00',
      expected_updated_at: stampOf(row),
    });
    const removed = await api.archive('E002', id);
    expect([edited, removed].map((res) => [res.status, res.body.code])).toStrictEqual([
      [422, 'outside_window'],
      [422, 'outside_window'],
    ]);
    expect(await dayOf(s, E.E005, '2026-09-26')).toStrictEqual([row]);
  });
});

describe('add-schedule-roster · scheduling · Nobody changes their own shifts for today or a past day', () => {
  it('Scenario: Her own shift today — Ma Hnin ends it at 5:00 PM: 422 self_action, unchanged', async () => {
    const mine = only(await dayOf(s, E.E002, '2026-10-05'));
    const res = await api.update('E002', mine.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(mine),
    });
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
    expect(await dayOf(s, E.E002, '2026-10-05')).toStrictEqual([mine]);
  });

  it('Scenario: Her own past day — she adds her own shift on Saturday 03/Oct: 422 self_action', async () => {
    const res = await api.create('E002', {
      employee_id: E.E002,
      branch_id: B3,
      shift_date: '2026-10-03',
      start_time: '10:00',
      end_time: '14:00',
    });
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
    expect(await dayOf(s, E.E002, '2026-10-03')).toStrictEqual([]);
  });

  it('Scenario: Her own shift tomorrow — 200', async () => {
    const tomorrow = only(await dayOf(s, E.E002, '2026-10-06'));
    const res = await api.update('E002', tomorrow.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(tomorrow),
    });
    expect([res.status, res.body.ends_at]).toStrictEqual([200, '2026-10-06T17:00:00+06:30']);
  });

  it('Scenario: Another manager — U Kyaw Zin changes Ma Hnin’s shift of 05/Oct: 200', async () => {
    const mine = only(await dayOf(s, E.E002, '2026-10-05'));
    const res = await api.update('E001', mine.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(mine),
    });
    expect([res.status, res.body.ends_at]).toStrictEqual([200, '2026-10-05T17:00:00+06:30']);
  });
});

describe('add-schedule-roster · scheduling · Shift writes in a finalized payroll period are refused', () => {
  let runId = '';
  const setRun = async (status: number) => {
    const at = new Date('2026-10-01T09:00:00+06:30');
    const calculated = { calculated_at: at, calculated_by_user_id: U.E001, rules_snapshot: {} };
    const finalized = { finalized_at: at, finalized_by_user_id: U.E001 };
    const data =
      status === PayrollRunStatus.FINALIZED
        ? { status, ...calculated, ...finalized }
        : { status, ...calculated, finalized_at: null, finalized_by_user_id: null };
    if (runId === '') {
      runId = (
        await s.prisma.payroll_runs.create({
          data: {
            id: randomUUID(),
            company_id: (await s.prisma.companies.findFirstOrThrow()).id,
            period_start: new Date('2026-09-01T00:00:00Z'),
            period_end: new Date('2026-09-30T00:00:00Z'),
            created_by_user_id: U.E001,
            ...data,
          },
        })
      ).id;
    } else {
      await s.prisma.payroll_runs.update({ where: { id: runId }, data });
    }
  };

  it('Scenario: The last day of a finalized September — 423 payroll_finalized with the period and status 3', async () => {
    await setRun(PayrollRunStatus.FINALIZED);
    const res = await api.create('E002', thida('2026-09-30'));
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
    expect(res.body.context).toStrictEqual({
      employee_id: E.E008,
      run_id: runId,
      period: { start: '2026-09-01', end: '2026-09-30' },
      status: 3,
    });
    expect(await dayOf(s, E.E008, '2026-09-30')).toStrictEqual([]);
  });

  it('Scenario: The first day after it — 01/Oct answers 201', async () => {
    expect((await api.create('E002', thida('2026-10-01'))).status).toBe(201);
  });

  it('Scenario: A calculated run — the same write on 30/Sep answers 201', async () => {
    await setRun(PayrollRunStatus.CALCULATED);
    expect((await api.create('E002', thida('2026-09-30'))).status).toBe(201);
  });
});
