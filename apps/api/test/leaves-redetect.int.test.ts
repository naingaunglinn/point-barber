import { type Leave, LeaveStatus, leaveSchema } from '@point/shared';
import {
  type MockInstance,
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { AttendanceDetector } from '../src/modules/scheduling/index.js';
import { leaveRow } from './builders/leaves.js';
import { E, U, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.15 — leave "Leave on today or earlier asks attendance to re-detect those dates"
// (P2-RULE-09 · P5-RULE-14 · D-ATT-03 · design D1 · D5). A spy on `AttendanceDetector.redetect` (the seam of
// add-schedule-roster); Monday 05/Oct/2026 10:00 AM. Ma Hnin (E002) is the B3 Manager, Ko Min (E005) and Ko Aung
// (E004) are Barbers at B3.
const at = (local: string) => new Date(`${local}+06:30`);
let t: SeededApp;
let api: LeavesHttp;
let spy: MockInstance<AttendanceDetector['redetect']>;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E002', 'E004', 'E005']);
  spy = vi.spyOn(t.app.get(AttendanceDetector), 'redetect');
});
afterAll(async () => {
  spy.mockRestore();
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T10:00:00'));
  spy.mockClear();
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const calls = () => spy.mock.calls.map(([, input]) => input);
const redetected = (employee: string, dates: string[], actor: string) => ({
  employee_id: employee,
  dates,
  actor_user_id: actor,
});

describe('add-leave-requests · leave · Leave on today or earlier asks attendance to re-detect those dates', () => {
  it('Scenario: Sick leave from yesterday — one call with Ko Min, 04 and 05/Oct, and Ma Hnin’s user', async () => {
    const res = await api.create(
      'E002',
      body('2026-10-04', { employee_id: E.E005, end_date: '2026-10-06' }),
    );
    expect(res.status).toBe(201);
    expect(calls()).toStrictEqual([redetected(E.E005, ['2026-10-04', '2026-10-05'], U.E002)]);
  });

  it('Scenario: An edit covers old and new dates — 03, 04 and 05/Oct', async () => {
    const created = leaveSchema.parse(
      (
        await api.create(
          'E002',
          body('2026-10-04', { employee_id: E.E005, end_date: '2026-10-06' }),
        )
      ).body,
    );
    spy.mockClear();
    const res = await api.update('E002', created.id, {
      start_date: '2026-10-03',
      end_date: '2026-10-04',
      expected_updated_at: created.updated_at,
    });
    expect(res.status).toBe(200);
    expect(calls()).toStrictEqual([
      redetected(E.E005, ['2026-10-03', '2026-10-04', '2026-10-05'], U.E002),
    ]);
  });

  it('approve, reject and cancel of a leave from 04/Oct re-detect its dates up to today', async () => {
    const approve = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    const reject = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    expect((await api.approve('E002', approve)).status).toBe(200);
    expect((await api.reject('E002', reject, { decision_note: 'Busy week' })).status).toBe(200);
    expect(calls()).toStrictEqual([
      redetected(E.E005, ['2026-10-04', '2026-10-05'], U.E002),
      redetected(E.E004, ['2026-10-04', '2026-10-05'], U.E002),
    ]);
    spy.mockClear();
    expect((await api.cancel('E002', approve, { note: 'Back at work' })).status).toBe(200);
    expect(calls()).toStrictEqual([redetected(E.E005, ['2026-10-04', '2026-10-05'], U.E002)]);
  });

  it('Scenario: A future leave — Ko Aung’s 08/Oct request, edit, approval and cancel call nothing', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    const edited = leaveSchema.parse(
      (
        await api.update('E004', created.id, {
          reason: 'Family',
          expected_updated_at: created.updated_at,
        })
      ).body,
    );
    expect((await api.approve('E002', edited.id)).status).toBe(200);
    expect((await api.cancel('E002', edited.id)).status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
  });

  it('a refused request and a repeat call nothing', async () => {
    const refused = await api.create(
      'E002',
      body('2026-10-04', { employee_id: E.E005, end_date: '2026-10-05', day_portion: 2 }),
    );
    expect(refused.status).toBe(422);
    const id = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-10-04',
      status: LeaveStatus.APPROVED,
    });
    const repeat = await api.approve('E002', id);
    expect(repeat.status).toBe(200);
    expect((repeat.body as Leave).status).toBe(LeaveStatus.APPROVED);
    expect(spy).not.toHaveBeenCalled();
  });
});
