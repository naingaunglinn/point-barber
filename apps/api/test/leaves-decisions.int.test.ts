import { type Leave, LeaveStatus, leaveSchema, moneyFromWire } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { bookingAt } from './builders/bookings.js';
import { leaveRow } from './builders/leaves.js';
import { answerAfterLockHeld } from './helpers/advisory-lock.js';
import { E, U, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests tasks 3.10 and 3.11 — leave "A pending leave is approved by another approver in scope" and
// "A pending leave is rejected with a note" (P2.LV.07 · P2.LV.08 · P2-RULE-09 · Part 2 §16 #4 · D-LV-02 · LR1 = A ·
// design D5). Monday 05/Oct/2026; Ma Hnin (E002) and U Kyaw Zin (E001) approve, Ko Zaw (E003) is B1's manager.
const at = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T11:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E003', 'E004', 'E005']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T11:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves and bookings it reads
  await t.prisma.leaves.deleteMany();
  // hard-delete: CG-TEST-09 — items first: they reference the bookings
  await t.prisma.booking_items.deleteMany();
  // hard-delete: CG-TEST-09 — the bookings of the previous test
  await t.prisma.bookings.deleteMany();
});

const leaveOf = (answer: { body: unknown }): Leave => leaveSchema.parse(answer.body);
const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;
const stored = (id: string) => t.prisma.leaves.findUniqueOrThrow({ where: { id } });
const auditRows = (id: string) =>
  t.prisma.audit_events.findMany({ where: { entity_id: id }, orderBy: { occurred_at: 'asc' } });

describe('add-leave-requests · leave · A pending leave is approved by another approver in scope', () => {
  // The approval's UPDATE runs the EXCLUDE again, so it takes the employee's leave lock like an insert does.
  it('Scenario: An approval takes the employee’s leave lock before it updates', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await answerAfterLockHeld(t.prisma, `leave:${E.E004}`, () =>
      api.approve('E002', id, { decision_note: 'OK' }),
    );
    expect(res.status).toBe(200);
  });

  it('Scenario: Ma Hnin approves Ko Aung’s day off — 200 with the decision and the two bookings', async () => {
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
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await api.approve('E002', id, { decision_note: 'OK' });
    expect(res.status).toBe(200);
    const leave = leaveOf(res);
    expect(leave).toMatchObject({
      status: LeaveStatus.APPROVED,
      decided_by_user_id: U.E002,
      decided_at: '2026-10-05T11:00:00+06:30',
      decision_note: 'OK',
    });
    expect(leave.affected_bookings?.map((item) => item.booking_id)).toStrictEqual([su, phyo]);
  });

  it('Scenario: Not her own leave — Ma Hnin gets 422 self_approval, U Kyaw Zin 200', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-12' });
    const own = await api.approve('E002', id);
    expect(own.status).toBe(422);
    expect(problemOf(own).code).toBe('self_approval');
    expect((await stored(id)).status).toBe(LeaveStatus.PENDING);
    const admin = await api.approve('E001', id);
    expect(admin.status).toBe(200);
    expect(leaveOf(admin).status).toBe(LeaveStatus.APPROVED);
  });

  it('Scenario: The requester may decide — Ma Hnin approves the Sick leave she requested for Ko Min', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    const res = await api.approve('E002', id);
    expect(res.status).toBe(200);
    expect(leaveOf(res)).toMatchObject({ status: LeaveStatus.APPROVED, decision_note: null });
  });

  it('Scenario: Out of scope and no code — Ko Zaw 403 forbidden, Ko Aung 403 with leave.approve', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-06' });
    const zaw = await api.approve('E003', id);
    expect(zaw.status).toBe(403);
    expect(problemOf(zaw).code).toBe('forbidden');
    const aung = await api.approve('E004', id);
    expect(aung.status).toBe(403);
    expect(problemOf(aung)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.approve' },
    });
    expect((await stored(id)).status).toBe(LeaveStatus.PENDING);
  });

  it('Scenario: Approve twice, approve a rejected leave — the repeat keeps the first decided_at', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    expect((await api.approve('E002', id, { decision_note: 'OK' })).status).toBe(200);
    t.clock?.set(at('2026-10-05T11:05:00'));
    const again = await api.approve('E002', id);
    expect(again.status).toBe(200);
    expect(leaveOf(again)).toMatchObject({
      decided_at: '2026-10-05T11:00:00+06:30',
      decision_note: 'OK',
    });
    expect(leaveOf(again).affected_bookings).toStrictEqual([]);
    const rejected = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-14',
      status: LeaveStatus.REJECTED,
    });
    const refused = await api.approve('E002', rejected);
    expect(refused.status).toBe(422);
    expect(problemOf(refused).code).toBe('leave_not_pending');
    const cancelled = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-16',
      status: LeaveStatus.CANCELLED,
    });
    expect((await api.approve('E002', cancelled)).status).toBe(422);
  });

  it('writes one audit row, leave.approve, with the note as its reason; a repeat and a refusal write none', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    await api.approve('E002', id, { decision_note: 'OK' });
    t.clock?.set(at('2026-10-05T11:05:00'));
    await api.approve('E002', id);
    await api.approve('E004', id);
    const rows = await auditRows(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'leave.approve',
      entity_type: 'leaves',
      reason: 'OK',
      before_data: { status: LeaveStatus.PENDING },
      after_data: { status: LeaveStatus.APPROVED },
    });
  });
});

describe('add-leave-requests · leave · A pending leave is rejected with a note', () => {
  it('Scenario: Two barbers are already off — 200, status 3, the decision and its note', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const note = 'Two barbers are already off that day';
    const res = await api.reject('E002', id, { decision_note: note });
    expect(res.status).toBe(200);
    expect(leaveOf(res)).toMatchObject({
      status: LeaveStatus.REJECTED,
      decided_by_user_id: U.E002,
      decided_at: '2026-10-05T11:00:00+06:30',
      decision_note: note,
    });
    expect(leaveOf(res).affected_bookings).toBeUndefined();
    const rows = await auditRows(id);
    expect(rows.map((row) => [row.action, row.reason])).toStrictEqual([['leave.reject', note]]);
    expect(rows[0]?.before_data).toStrictEqual({ status: LeaveStatus.PENDING });
  });

  it('Scenario: Without a note — {} is invalid_type, "" is too_small, 501 is too_big; the leave stays PENDING', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const missing = await api.reject('E002', id, {});
    expect(missing.status).toBe(400);
    expect(problemOf(missing).errors).toMatchObject([
      { field: 'decision_note', code: 'invalid_type' },
    ]);
    const empty = await api.reject('E002', id, { decision_note: '' });
    expect(empty.status).toBe(400);
    expect(problemOf(empty).errors).toMatchObject([{ field: 'decision_note', code: 'too_small' }]);
    const long = await api.reject('E002', id, { decision_note: 'a'.repeat(501) });
    expect(long.status).toBe(400);
    expect(problemOf(long).errors).toMatchObject([{ field: 'decision_note', code: 'too_big' }]);
    expect((await stored(id)).status).toBe(LeaveStatus.PENDING);
  });

  it('Scenario: Reject an approved leave — 422 leave_not_pending; a repeat of a reject is 200 unchanged', async () => {
    const approved = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.APPROVED,
    });
    const refused = await api.reject('E002', approved, { decision_note: 'No' });
    expect(refused.status).toBe(422);
    expect(problemOf(refused).code).toBe('leave_not_pending');
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-14' });
    await api.reject('E002', id, { decision_note: 'First' });
    t.clock?.set(at('2026-10-05T11:30:00'));
    const again = await api.reject('E002', id, { decision_note: 'Second' });
    expect(again.status).toBe(200);
    expect(leaveOf(again)).toMatchObject({
      decision_note: 'First',
      decided_at: '2026-10-05T11:00:00+06:30',
    });
    expect(await auditRows(id)).toHaveLength(1);
  });

  it('Scenario: self_approval and the access answers are those of approve', async () => {
    const own = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-12' });
    const self = await api.reject('E002', own, { decision_note: 'No' });
    expect(self.status).toBe(422);
    expect(problemOf(self).code).toBe('self_approval');
    expect((await api.reject('E001', own, { decision_note: 'No' })).status).toBe(200);
    const other = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-06' });
    expect((await api.reject('E003', other, { decision_note: 'No' })).status).toBe(403);
    expect((await api.reject('E004', other, { decision_note: 'No' })).status).toBe(403);
  });

  it('a rejected leave covers nothing: its affected bookings are []', async () => {
    await bookingAt(t.prisma, { branch: B3, status: 1, startsAt: at('2026-10-08T10:00:00') });
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    await api.reject('E002', id, { decision_note: 'No' });
    const res = await api.affected('E002', id);
    expect(res.status).toBe(200);
    expect(res.body).toStrictEqual({ items: [] });
  });
});
