import { type Leave, LeaveStatus, leaveSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { leaveRow } from './builders/leaves.js';
import { answerAfterLockHeld } from './helpers/advisory-lock.js';
import { E, PAID, SICK, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { resetLeaveTypes } from './helpers/leave-types.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.9 (with the edit cases of 3.2, 3.4 and 3.5) — leave "A pending leave is edited by its
// requester, its employee or leave.update" (P2.LV.05 · P2-RULE-09 · API-IDEM-04 · D-LV-02 · design D5). Monday
// 05/Oct/2026; the leaves are built with `leaveRow` at 9:00 AM, so `expected_updated_at` is 09:00:00.000.
const at = (local: string) => new Date(`${local}+06:30`);
const STAMP = '2026-10-05T09:00:00.000+06:30';
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T09:30:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E003', 'E004', 'E005']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T09:30:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
  await resetLeaveTypes(t.prisma);
});

const leaveOf = (answer: { body: unknown }): Leave => leaveSchema.parse(answer.body);
const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;
const stored = (id: string) => t.prisma.leaves.findUniqueOrThrow({ where: { id } });

describe('add-leave-requests · leave · A pending leave is edited by its requester, its employee or leave.update', () => {
  // An edit that moves the dates runs the EXCLUDE on its UPDATE, so it takes the employee's leave lock too.
  it('Scenario: An edit takes the employee’s leave lock before it updates', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await answerAfterLockHeld(t.prisma, `leave:${E.E004}`, () =>
      api.update('E004', id, {
        start_date: '2026-10-09',
        end_date: '2026-10-09',
        expected_updated_at: STAMP,
      }),
    );
    expect(res.status).toBe(200);
  });

  it('Scenario: Move a day off by one day — 200, updated_at 9:30 AM, still PENDING', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await api.update('E004', id, {
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      expected_updated_at: STAMP,
    });
    expect(res.status).toBe(200);
    expect(leaveOf(res)).toMatchObject({
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      status: LeaveStatus.PENDING,
      updated_at: '2026-10-05T09:30:00.000+06:30',
    });
    expect(leaveOf(res).affected_bookings).toBeUndefined();
  });

  it('Scenario: A stale edit — 409 conflict, the reason is unchanged', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    await api.update('E004', id, {
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      expected_updated_at: STAMP,
    });
    const stale = await api.update('E004', id, { reason: 'Family', expected_updated_at: STAMP });
    expect(stale.status).toBe(409);
    expect(problemOf(stale).code).toBe('conflict');
    expect((await stored(id)).reason).toBeNull();
  });

  it('Scenario: The manager edits for him, and the employee edits what his manager requested', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const manager = await api.update('E002', id, { reason: 'Family', expected_updated_at: STAMP });
    expect(manager.status).toBe(200);
    expect(leaveOf(manager).reason).toBe('Family');
    const asked = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-14',
    });
    const employee = await api.update('E005', asked, {
      reason: 'Clinic',
      expected_updated_at: STAMP,
    });
    expect(employee.status).toBe(200);
  });

  it('Scenario: An approved leave cannot be edited — 422 leave_not_pending', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.APPROVED,
    });
    const res = await api.update('E004', id, {
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      expected_updated_at: STAMP,
    });
    expect(res.status).toBe(422);
    expect(problemOf(res).code).toBe('leave_not_pending');
    expect((await stored(id)).start_date.toISOString()).toBe('2026-10-08T00:00:00.000Z');
  });

  it('Scenario: Others — Ko Min gets 403 leave.update, Ko Zaw 403; the leave is unchanged', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const colleague = await api.update('E005', id, { reason: 'x', expected_updated_at: STAMP });
    expect(colleague.status).toBe(403);
    expect(problemOf(colleague)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.update' },
    });
    const other = await api.update('E003', id, { reason: 'x', expected_updated_at: STAMP });
    expect(other.status).toBe(403);
    expect(problemOf(other).code).toBe('forbidden');
    expect((await stored(id)).reason).toBeNull();
  });

  it('a body without expected_updated_at is a 400 on it, and an unknown id is 404 for the holder', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const missing = await api.update('E004', id, { reason: 'x' });
    expect(missing.status).toBe(400);
    expect(problemOf(missing).errors).toMatchObject([
      { field: 'expected_updated_at', code: 'invalid_type' },
    ]);
    const unknown = await api.update('E001', '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70', {
      reason: 'x',
      expected_updated_at: STAMP,
    });
    expect(unknown.status).toBe(404);
  });

  it('the edit is audited once: leave.update with the changed members only', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    expect(
      (await api.update('E004', id, { reason: 'Family', expected_updated_at: STAMP })).status,
    ).toBe(200);
    const rows = await t.prisma.audit_events.findMany({ where: { entity_id: id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'leave.update',
      entity_type: 'leaves',
      before_data: { reason: null },
      after_data: { reason: 'Family' },
    });
  });
});

describe('add-leave-requests · leave · An edit passes the rules of a create', () => {
  it('Scenario: An edit that keeps an old start date — only the reason changes → 200 on 06/Oct', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-09-28' });
    t.clock?.set(at('2026-10-06T10:00:00'));
    const res = await api.update('E005', id, { reason: 'Clinic', expected_updated_at: STAMP });
    expect(res.status).toBe(200);
    expect(leaveOf(res).start_date).toBe('2026-09-28');
  });

  it('an edit that moves the start before the bound is 400 too_small; sending the same start is no change', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-09-28' });
    const same = await api.update('E005', id, {
      start_date: '2026-09-28',
      expected_updated_at: STAMP,
    });
    expect(same.status).toBe(200);
    const early = await api.update('E005', id, {
      start_date: '2026-09-27',
      expected_updated_at: '2026-10-05T09:30:00.000+06:30',
    });
    expect(early.status).toBe(400);
    expect(problemOf(early).errors).toStrictEqual([
      { field: 'start_date', code: 'too_small', params: { minimum: '2026-09-28' } },
    ]);
  });

  it('the merged result is checked: an end before the stored start → end_before_start; half a day over two dates → 422', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      end: '2026-10-09',
    });
    const before = await api.update('E004', id, {
      end_date: '2026-10-07',
      expected_updated_at: STAMP,
    });
    expect(before.status).toBe(400);
    expect(problemOf(before).errors).toMatchObject([
      { field: 'end_date', code: 'end_before_start' },
    ]);
    const half = await api.update('E004', id, { day_portion: 2, expected_updated_at: STAMP });
    expect(half.status).toBe(422);
    expect(problemOf(half).code).toBe('half_day_single_date');
  });

  it('Scenario: A pending leave keeps its type — an edit of the reason while the type is INACTIVE → 200', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-06', typeId: SICK });
    await t.prisma.leave_types.update({ where: { id: SICK }, data: { status: 0 } });
    const res = await api.update('E005', id, { reason: 'Clinic', expected_updated_at: STAMP });
    expect(res.status).toBe(200);
    expect(leaveOf(res).leave_type_id).toBe(SICK);
  });

  it('a change to an INACTIVE or unknown type is 404 and leaves the row alone', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-06' });
    await t.prisma.leave_types.update({ where: { id: SICK }, data: { status: 0 } });
    const inactive = await api.update('E005', id, {
      leave_type_id: SICK,
      expected_updated_at: STAMP,
    });
    expect(inactive.status).toBe(404);
    const unknown = await api.update('E005', id, {
      leave_type_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e99',
      expected_updated_at: STAMP,
    });
    expect(unknown.status).toBe(404);
    expect((await stored(id)).leave_type_id).toBe(PAID);
  });

  it('overlap: moving onto the dates of another leave of the employee → 409; onto a rejected one → 200', async () => {
    await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-09' });
    await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-10',
      status: LeaveStatus.REJECTED,
    });
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const clash = await api.update('E004', id, {
      start_date: '2026-10-09',
      end_date: '2026-10-09',
      expected_updated_at: STAMP,
    });
    expect(clash.status).toBe(409);
    expect(problemOf(clash).code).toBe('leave_overlap');
    expect((await stored(id)).start_date.toISOString()).toBe('2026-10-08T00:00:00.000Z');
    const free = await api.update('E004', id, {
      start_date: '2026-10-10',
      end_date: '2026-10-10',
      expected_updated_at: STAMP,
    });
    expect(free.status).toBe(200);
  });

  it('a leave does not overlap itself: changing the portion of the same date is fine', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await api.update('E004', id, { day_portion: 3, expected_updated_at: STAMP });
    expect(res.status).toBe(200);
    expect(leaveOf(res).day_portion).toBe(3);
  });
});
