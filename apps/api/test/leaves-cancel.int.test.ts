import { type Leave, LeaveStatus, leaveSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { leaveRow } from './builders/leaves.js';
import { U, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.12 — leave "Who may cancel a leave depends on its status" (P2.LV.06 · P2-RULE-09 ·
// Part 2 §16 #3 · D-LV-02 · LR1 = A · design D3 / D5). Monday 05/Oct/2026, 10:00 AM; the policy `leave.cancel`
// is the unit-tested table of A2 — here its answers over HTTP, and the state answers behind it.
const at = (local: string) => new Date(`${local}+06:30`);
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E003', 'E004', 'E005']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T10:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const leaveOf = (answer: { body: unknown }): Leave => leaveSchema.parse(answer.body);
const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;
const auditRows = (id: string) =>
  t.prisma.audit_events.findMany({ where: { entity_id: id }, orderBy: { occurred_at: 'asc' } });

describe('add-leave-requests · leave · Who may cancel a leave depends on its status', () => {
  it('Scenario: A barber withdraws his request — 200, CANCELLED at 10:00 AM, no affected bookings', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const res = await api.cancel('E004', id);
    expect(res.status).toBe(200);
    expect(leaveOf(res)).toMatchObject({
      status: LeaveStatus.CANCELLED,
      cancelled_by_user_id: U.E004,
      cancelled_at: '2026-10-05T10:00:00+06:30',
    });
    expect((await api.affected('E004', id)).body).toStrictEqual({ items: [] });
  });

  it('Scenario: The employee cancels what the manager requested', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E005',
      requestedBy: 'E002',
      start: '2026-10-04',
      end: '2026-10-06',
    });
    const res = await api.cancel('E005', id);
    expect(res.status).toBe(200);
    expect(leaveOf(res).status).toBe(LeaveStatus.CANCELLED);
  });

  it('a PENDING leave is also cancelled by a leave.delete holder of the branch, not by another branch’s manager', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E004', start: '2026-10-08' });
    const zaw = await api.cancel('E003', id);
    expect(zaw.status).toBe(403);
    expect(problemOf(zaw)).toMatchObject({ code: 'forbidden' });
    const colleague = await api.cancel('E005', id);
    expect(colleague.status).toBe(403);
    expect(problemOf(colleague)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.delete' },
    });
    expect((await api.cancel('E002', id)).status).toBe(200);
  });

  it('Scenario: An approved leave needs the approver — Ko Aung 403 leave.approve, Ma Hnin 200 with the note as audit reason', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.APPROVED,
    });
    const barber = await api.cancel('E004', id);
    expect(barber.status).toBe(403);
    expect(problemOf(barber)).toMatchObject({
      code: 'forbidden',
      context: { required: 'leave.approve' },
    });
    const manager = await api.cancel('E002', id, { note: 'Barber is back' });
    expect(manager.status).toBe(200);
    expect(leaveOf(manager).status).toBe(LeaveStatus.CANCELLED);
    const rows = await auditRows(id);
    expect(rows.map((row) => [row.action, row.reason])).toStrictEqual([
      ['leave.cancel', 'Barber is back'],
    ]);
    expect(rows[0]?.before_data).toStrictEqual({ status: LeaveStatus.APPROVED });
    expect(rows[0]?.after_data).toStrictEqual({ status: LeaveStatus.CANCELLED });
  });

  it('Scenario: Twice, and a rejected leave — the repeat keeps the first cancelled_at and writes no audit row', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.APPROVED,
    });
    await api.cancel('E002', id, { note: 'Barber is back' });
    t.clock?.set(at('2026-10-05T10:30:00'));
    const again = await api.cancel('E002', id);
    expect(again.status).toBe(200);
    expect(leaveOf(again)).toMatchObject({
      status: LeaveStatus.CANCELLED,
      cancelled_at: '2026-10-05T10:00:00+06:30',
    });
    expect(await auditRows(id)).toHaveLength(1);
    const rejected = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-10-06',
      status: LeaveStatus.REJECTED,
    });
    const refused = await api.cancel('E005', rejected);
    expect(refused.status).toBe(422);
    expect(problemOf(refused).code).toBe('leave_not_pending');
  });

  it('a party reaches the state answer of a CANCELLED leave: 200 for the employee', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-08',
      status: LeaveStatus.CANCELLED,
    });
    expect((await api.cancel('E004', id)).status).toBe(200);
  });

  it('an unknown id: 404 for a holder, 403 for a barber', async () => {
    const unknown = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
    expect((await api.cancel('E001', unknown)).status).toBe(404);
    expect((await api.cancel('E004', unknown)).status).toBe(403);
  });
});
