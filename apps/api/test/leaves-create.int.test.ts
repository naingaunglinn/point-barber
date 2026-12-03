import { type Leave, LeaveStatus, leaveSchema, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { answerAfterLockHeld } from './helpers/advisory-lock.js';
import { leaveRow } from './builders/leaves.js';
import { E, PAID, SICK, U, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { resetLeaveTypes } from './helpers/leave-types.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests tasks 3.2 – 3.5 — leave "A leave is requested by the employee, or on their behalf", "Dates and
// day portion of a leave", "A leave starts at most 7 days before today", "A leave is requested only with an active
// leave type", "A leave for an inactive employee is refused" and "Leaves of one employee never overlap"
// (P2.LV.03 · P2-RULE-09 · D-LV-02 · LR2 – LR4 · API-IDEM-05 · design D5). Monday 05/Oct/2026, 9:00 AM; Ma Hnin
// (E002) manages B3, Ko Zaw (E003) B1, Ko Aung (E004) and Ko Min (E005) are B3 barbers, Ko Naing (E009) has left.
const at = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T09:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E003', 'E004', 'E005']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T09:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves, bookings and types it reads
  await t.prisma.leaves.deleteMany();
  // hard-delete: CG-TEST-09 — items first: they reference the bookings
  await t.prisma.booking_items.deleteMany();
  // hard-delete: CG-TEST-09 — the bookings of the previous test
  await t.prisma.bookings.deleteMany();
  await resetLeaveTypes(t.prisma);
});

const leaveOf = (answer: { body: unknown }): Leave => leaveSchema.parse(answer.body);
const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;
const countLeaves = () => t.prisma.leaves.count();

describe('add-leave-requests · leave · A leave is requested by the employee, or on their behalf', () => {
  it('Scenario: A barber asks for a day off — 201, Location, PENDING, created at 9:00 AM', async () => {
    const res = await api.create('E004', body('2026-10-08'));
    expect(res.status).toBe(201);
    const leave = leaveOf(res);
    expect(leave).toMatchObject({
      employee_id: E.E004,
      day_portion: 1,
      status: LeaveStatus.PENDING,
      requested_by_user_id: U.E004,
      created_at: '2026-10-05T09:00:00+06:30',
      leave_type: { id: PAID, name_en: 'Paid leave', is_paid: true },
      employee: { id: E.E004, name_en: 'Ko Aung' },
      reason: null,
      decided_by_user_id: null,
      affected_bookings: [],
    });
    expect(res.headers['location']).toBe(`/api/v1/leaves/${leave.id}`);
  });

  it('Scenario: A manager requests for her barber — requested_by is Ma Hnin', async () => {
    const res = await api.create('E002', {
      employee_id: E.E005,
      leave_type_id: SICK,
      start_date: '2026-10-04',
      end_date: '2026-10-06',
      day_portion: 1,
    });
    expect(res.status).toBe(201);
    expect(leaveOf(res)).toMatchObject({
      employee_id: E.E005,
      requested_by_user_id: U.E002,
      status: LeaveStatus.PENDING,
      start_date: '2026-10-04',
      end_date: '2026-10-06',
    });
  });

  it('a null employee_id is the caller’s own, and the two refusals write nothing', async () => {
    expect((await api.create('E004', body('2026-10-08', { employee_id: null }))).status).toBe(201);
    const barber = await api.create('E004', body('2026-10-09', { employee_id: E.E005 }));
    expect(barber.status).toBe(403);
    expect(problemOf(barber)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.create' },
    });
    const other = await api.create('E003', body('2026-10-09', { employee_id: E.E005 }));
    expect(other.status).toBe(403);
    expect(problemOf(other).code).toBe('forbidden');
    expect(await countLeaves()).toBe(1);
  });

  it('Scenario: An unknown employee — U Kyaw Zin gets 404', async () => {
    const res = await api.create(
      'E001',
      body('2026-10-08', {
        employee_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70',
      }),
    );
    expect(res.status).toBe(404);
    expect(problemOf(res).code).toBe('not_found');
  });

  it('writes one audit row, leave.request, for the leave', async () => {
    const leave = leaveOf(await api.create('E004', body('2026-10-08')));
    const rows = await t.prisma.audit_events.findMany({ where: { entity_id: leave.id } });
    expect(rows.map((row) => [row.action, row.entity_type])).toStrictEqual([
      ['leave.request', 'leaves'],
    ]);
  });
});

describe('add-leave-requests · leave · Dates and day portion of a leave', () => {
  it('Scenario: A morning off — 09/Oct MORNING is 201 with one date', async () => {
    const res = await api.create('E004', body('2026-10-09', { day_portion: 2 }));
    expect(res.status).toBe(201);
    expect(leaveOf(res)).toMatchObject({
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      day_portion: 2,
    });
  });

  it('Scenario: Half a day over two dates — 422 half_day_single_date, nothing written', async () => {
    for (const portion of [2, 3]) {
      const res = await api.create(
        'E004',
        body('2026-10-08', {
          end_date: '2026-10-09',
          day_portion: portion,
        }),
      );
      expect(res.status).toBe(422);
      expect(problemOf(res).code).toBe('half_day_single_date');
    }
    expect(await countLeaves()).toBe(0);
  });

  it('Scenario: The end before the start — 400 end_before_start on end_date', async () => {
    const res = await api.create('E004', body('2026-10-08', { end_date: '2026-10-07' }));
    expect(res.status).toBe(400);
    expect(problemOf(res).errors).toMatchObject([{ field: 'end_date', code: 'end_before_start' }]);
  });

  it('Scenario: Reason limits — 1,000 passes, 1,001 → too_big, blank → null', async () => {
    const long = await api.create('E004', body('2026-10-08', { reason: 'a'.repeat(1000) }));
    expect(long.status).toBe(201);
    expect(leaveOf(long).reason).toHaveLength(1000);
    const tooLong = await api.create('E004', body('2026-10-09', { reason: 'a'.repeat(1001) }));
    expect(tooLong.status).toBe(400);
    expect(problemOf(tooLong).errors).toMatchObject([
      { field: 'reason', code: 'too_big', params: { maximum: 1000 } },
    ]);
    const blank = await api.create('E004', body('2026-10-09', { reason: '  ' }));
    expect(blank.status).toBe(201);
    expect(leaveOf(blank).reason).toBeNull();
  });

  it('day_portion is required: missing → 400 on day_portion', async () => {
    const { day_portion: _omitted, ...rest } = body('2026-10-08');
    const res = await api.create('E004', rest);
    expect(res.status).toBe(400);
    expect(problemOf(res).errors).toMatchObject([{ field: 'day_portion' }]);
  });
});

describe('add-leave-requests · leave · A leave starts at most 7 days before today', () => {
  it('Scenario: Seven days back is accepted, eight days back is refused with the minimum', async () => {
    const ok = await api.create('E005', body('2026-09-28', { leave_type_id: SICK }));
    expect(ok.status).toBe(201);
    const refused = await api.create('E005', body('2026-09-27', { leave_type_id: SICK }));
    expect(refused.status).toBe(400);
    expect(problemOf(refused).errors).toStrictEqual([
      { field: 'start_date', code: 'too_small', params: { minimum: '2026-09-28' } },
    ]);
    expect(await countLeaves()).toBe(1);
  });

  it('Scenario: Midnight moves the bound — 23:59 on 05/Oct accepts 28/Sep, 00:00 on 06/Oct does not', async () => {
    t.clock?.set(at('2026-10-05T23:59:00'));
    const before = await api.create('E005', body('2026-09-28'));
    expect(before.status).toBe(201);
    t.clock?.set(at('2026-10-06T00:00:00'));
    const after = await api.create('E004', body('2026-09-28'));
    expect(after.status).toBe(400);
    expect(problemOf(after).errors).toStrictEqual([
      { field: 'start_date', code: 'too_small', params: { minimum: '2026-09-29' } },
    ]);
  });

  it('no upper bound: a leave a year ahead is accepted', async () => {
    expect((await api.create('E004', body('2027-10-05'))).status).toBe(201);
  });
});

describe('add-leave-requests · leave · A leave is requested only with an active leave type', () => {
  it('Scenario: Sick leave is switched off — 404, nothing written', async () => {
    await t.prisma.leave_types.update({ where: { id: SICK }, data: { status: 0 } });
    const res = await api.create('E005', body('2026-10-06', { leave_type_id: SICK }));
    expect(res.status).toBe(404);
    expect(problemOf(res).code).toBe('not_found');
    expect(await countLeaves()).toBe(0);
  });

  it('Scenario: An archived type and an unknown type are 404', async () => {
    const created = await api.call('post', 'E001', '/leave-types', {
      name_mm: 'သင်တန်းခွင့်',
      name_en: 'Training',
      is_paid: true,
    });
    const training = (created.body as { id: string }).id;
    expect((await api.call('post', 'E001', `/leave-types/${training}/archive`)).status).toBe(200);
    const archived = await api.create('E004', body('2026-10-08', { leave_type_id: training }));
    expect(archived.status).toBe(404);
    const unknown = await api.create(
      'E004',
      body('2026-10-08', { leave_type_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e99' }),
    );
    expect(unknown.status).toBe(404);
    expect(await countLeaves()).toBe(0);
  });
});

describe('add-leave-requests · leave · A leave for an inactive employee is refused', () => {
  it('Scenario: Ko Naing has left — U Kyaw Zin gets 422 employee_inactive, Ma Hnin 403', async () => {
    const admin = await api.create('E001', body('2026-10-08', { employee_id: E.E009 }));
    expect(admin.status).toBe(422);
    expect(problemOf(admin).code).toBe('employee_inactive');
    const manager = await api.create('E002', body('2026-10-08', { employee_id: E.E009 }));
    expect(manager.status).toBe(403);
    expect(problemOf(manager).code).toBe('forbidden');
    expect(await countLeaves()).toBe(0);
  });
});

describe('add-leave-requests · leave · Leaves of one employee never overlap', () => {
  it('Scenario: The afternoon of a full day off — 409 leave_overlap, nothing written', async () => {
    expect((await api.create('E004', body('2026-10-08'))).status).toBe(201);
    const res = await api.create('E004', body('2026-10-08', { day_portion: 3 }));
    expect(res.status).toBe(409);
    expect(problemOf(res).code).toBe('leave_overlap');
    expect(await countLeaves()).toBe(1);
  });

  it('Scenario: Morning and afternoon of one date are both accepted, next to the FULL leave before', async () => {
    expect((await api.create('E004', body('2026-10-08'))).status).toBe(201);
    expect((await api.create('E004', body('2026-10-09', { day_portion: 2 }))).status).toBe(201);
    expect((await api.create('E004', body('2026-10-09', { day_portion: 3 }))).status).toBe(201);
    expect((await api.create('E004', body('2026-10-09', { day_portion: 2 }))).status).toBe(409);
  });

  it('Scenario: A rejected leave frees its dates; a cancelled one too', async () => {
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.REJECTED,
    });
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-10',
      status: LeaveStatus.CANCELLED,
    });
    expect((await api.create('E004', body('2026-10-08'))).status).toBe(201);
    expect((await api.create('E004', body('2026-10-10'))).status).toBe(201);
  });

  it('a multi-day leave overlapping one date of another is refused; other employees are free', async () => {
    expect((await api.create('E004', body('2026-10-08'))).status).toBe(201);
    const span = await api.create('E004', body('2026-10-06', { end_date: '2026-10-08' }));
    expect(span.status).toBe(409);
    expect((await api.create('E005', body('2026-10-08'))).status).toBe(201);
  });

  // The EXCLUDE inserts its tuple, then checks: two overlapping inserts in flight wait for each other and
  // PostgreSQL ends one with 40P01, a 500 (seen in CI on 03/Dec). The employee's leave lock prevents it.
  it('Scenario: A request takes the employee’s leave lock before it inserts', async () => {
    const res = await answerAfterLockHeld(t.prisma, `leave:${E.E004}`, () =>
      api.create('E004', body('2026-10-12')),
    );
    expect(res.status).toBe(201);
  });

  it('Scenario: Two requests at the same moment — one 201, one 409, one leave for 12/Oct', async () => {
    const [phone, laptop] = await Promise.all([
      api.create('E004', body('2026-10-12')),
      api.create('E002', body('2026-10-12', { employee_id: E.E004 })),
    ]);
    expect([phone.status, laptop.status].sort()).toStrictEqual([201, 409]);
    const loser = phone.status === 409 ? phone : laptop;
    expect(problemOf(loser).code).toBe('leave_overlap');
    expect(await t.prisma.leaves.count({ where: { employee_id: E.E004 } })).toBe(1);
  });
});

describe('add-leave-requests · leave · A leave lists the bookings that fall inside its time', () => {
  it('Scenario: The 201 of a FULL day carries the two BOOKED bookings, not the CANCELLED one', async () => {
    const su = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-08T10:00:00'),
    });
    const phyo = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-08T14:00:00'),
      customer: { id: FIXTURE_IDS.customers.MA_SU, name: 'Ko Phyo' },
      items: [{ service: FIXTURE_IDS.services.HAIRCUT, price: moneyFromWire(10000), minutes: 45 }],
    });
    await bookingAt(t.prisma, { branch: B3, status: 0, startsAt: at('2026-10-08T11:00:00') });
    const res = await api.create('E004', body('2026-10-08'));
    expect(res.status).toBe(201);
    expect(leaveOf(res).affected_bookings).toMatchObject([
      { booking_id: su, starts_at: '2026-10-08T10:00:00+06:30', status: 1, branch_id: B3 },
      {
        booking_id: phyo,
        starts_at: '2026-10-08T14:00:00+06:30',
        ends_at: '2026-10-08T14:45:00+06:30',
      },
    ]);
  });

  it('Scenario: The cut-off boundary — MORNING lists Ma Su only, AFTERNOON Ko Phyo only', async () => {
    const su = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-09T12:30:00'),
    });
    const phyo = await bookingAt(t.prisma, {
      branch: B3,
      status: 1,
      startsAt: at('2026-10-09T13:00:00'),
      customer: { id: FIXTURE_IDS.customers.MA_SU, name: 'Ko Phyo' },
    });
    const morning = leaveOf(await api.create('E004', body('2026-10-09', { day_portion: 2 })));
    expect(morning.affected_bookings?.map((item) => item.booking_id)).toStrictEqual([su]);
    const afternoon = leaveOf(await api.create('E004', body('2026-10-09', { day_portion: 3 })));
    expect(afternoon.affected_bookings?.map((item) => item.booking_id)).toStrictEqual([phyo]);
  });
});
