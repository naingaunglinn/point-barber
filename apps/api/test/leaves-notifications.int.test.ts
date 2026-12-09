import { leaveSchema } from '@point/shared';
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

import { Notifications } from '../src/modules/platform/index.js';
import { leaveRow } from './builders/leaves.js';
import { E, SICK, U, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 4.2 — leave "Approvers and employees are notified in the app" (Part 2 §13 · Part 8 §15 ·
// P8-RULE-02 · D-NTF-01 · D-LV-02 · design D9). A spy on `Notifications.emit` (it still runs); Monday 05/Oct/2026
// 10:00 AM. Ko Aung (E004) and Ko Min (E005) are Barbers at B3, Ma Hnin (E002) the B3 Manager, U Kyaw Zin (E001)
// the Admin assigned to B3, Ko Zaw (E003) the B1 Manager.
const at = (local: string) => new Date(`${local}+06:30`);
let t: SeededApp;
let api: LeavesHttp;
let spy: MockInstance<Notifications['emit']>;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E004']);
  spy = vi.spyOn(t.app.get(Notifications), 'emit');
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

const sent = () => spy.mock.calls.map(([code, input]) => ({ code, input }));
const usersOf = (index: number) => [...(sent()[index]?.input.recipients ?? [])].sort();

describe('add-leave-requests · leave · Approvers and employees are notified in the app', () => {
  it('Scenario: Ko Aung’s request — Ma Hnin and U Kyaw Zin, not Ko Aung and not Ko Zaw', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    expect(sent().map((call) => call.code)).toStrictEqual(['leave.requested']);
    expect(usersOf(0)).toStrictEqual([U.E001, U.E002].sort());
    expect(sent()[0]?.input).toMatchObject({
      entity_type: 'leaves',
      entity_id: created.id,
      link_params: { leave_id: created.id },
      actor_user_id: U.E004,
      payload: {
        leave_id: created.id,
        employee_id: E.E004,
        start_date: '2026-10-08',
        end_date: '2026-10-08',
        day_portion: 1,
        status: 1,
        // The name the bell's sentence needs (`{employee}`): the employee's master name at emit time.
        employee_name: created.employee.name_mm,
      },
    });
    expect(created.employee.name_mm).not.toBe('');
    const rows = await t.prisma.notifications.findMany({ where: { entity_id: created.id } });
    expect(rows.map((row) => row.user_id).sort()).toStrictEqual([U.E001, U.E002].sort());
  });

  it('Scenario: on behalf and a manager’s own request — each notifies U Kyaw Zin only', async () => {
    await api.create('E002', body('2026-10-08', { employee_id: E.E005, leave_type_id: SICK }));
    await api.create('E002', body('2026-10-09'));
    expect(sent()).toHaveLength(2);
    expect([usersOf(0), usersOf(1)]).toStrictEqual([[U.E001], [U.E001]]);
  });

  it('an edit raises no notification', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    spy.mockClear();
    await api.update('E004', created.id, {
      reason: 'Family',
      expected_updated_at: created.updated_at,
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it('Scenario: decision and cancellations — leave.decided to Ko Aung, a cancel by him to the approvers, a cancel by Ma Hnin to him', async () => {
    const approved = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    spy.mockClear();
    await api.approve('E002', approved.id);
    expect(sent().map((call) => call.code)).toStrictEqual(['leave.decided']);
    expect(usersOf(0)).toStrictEqual([U.E004]);
    spy.mockClear();

    const pending = leaveSchema.parse((await api.create('E004', body('2026-10-12'))).body);
    spy.mockClear();
    await api.cancel('E004', pending.id);
    expect(sent().map((call) => call.code)).toStrictEqual(['leave.cancelled']);
    expect(usersOf(0)).toStrictEqual([U.E001, U.E002].sort());
    spy.mockClear();

    await api.cancel('E002', approved.id, { note: 'Back at work' });
    expect(sent().map((call) => call.code)).toStrictEqual(['leave.cancelled']);
    expect(usersOf(0)).toStrictEqual([U.E004]);
  });

  it('a refusal, a repeat and a failing notification send nothing and change nothing', async () => {
    const own = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-08' });
    expect((await api.approve('E002', own)).status).toBe(422);
    const id = leaveSchema.parse((await api.create('E004', body('2026-10-09'))).body).id;
    expect((await api.approve('E002', id)).status).toBe(200);
    spy.mockClear();
    expect((await api.approve('E002', id)).status).toBe(200);
    expect(spy).not.toHaveBeenCalled();

    const next = leaveSchema.parse((await api.create('E004', body('2026-10-13'))).body);
    spy.mockClear();
    spy.mockRejectedValueOnce(new Error('inbox is down'));
    const res = await api.approve('E002', next.id);
    expect(res.status).toBe(200);
    expect(leaveSchema.parse(res.body).status).toBe(2);
  });
});
