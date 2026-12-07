import { LeaveStatus, leaveSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { leaveRow } from './builders/leaves.js';
import { E, body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests tasks 4.3 and 4.4 — leave "Every committed leave write leaves one audit row" (P2-RULE-12 ·
// API-AUD-01 · D-AUD-01) and "A leave carries the names it is shown with" (owner LR6 · API-DATA-05). Monday
// 05/Oct/2026 10:00 AM; Ko Aung (E004) and Ko Min (E005) are Barbers at B3, Ma Hnin (E002) the B3 Manager.
const at = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
let t: SeededApp;
let api: LeavesHttp;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E002', 'E004']);
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T10:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const auditRows = (id: string) =>
  t.prisma.audit_events.findMany({ where: { entity_id: id }, orderBy: { occurred_at: 'asc' } });

describe('add-leave-requests · leave · Every committed leave write leaves one audit row', () => {
  it('Scenario: Request and reject — two rows, both with the employee’s primary branch B3', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    t.clock?.set(at('2026-10-05T10:05:00'));
    const note = 'Two barbers are already off that day';
    expect((await api.reject('E002', created.id, { decision_note: note })).status).toBe(200);
    const rows = await auditRows(created.id);
    expect(rows.map((row) => row.action)).toStrictEqual(['leave.request', 'leave.reject']);
    const [request, reject] = rows;
    expect(request).toMatchObject({
      source: 1,
      entity_type: 'leaves',
      branch_id: B3,
      before_data: null,
    });
    expect(reject).toMatchObject({
      source: 1,
      entity_type: 'leaves',
      branch_id: B3,
      before_data: { status: LeaveStatus.PENDING },
      reason: note,
    });
    expect((reject?.after_data as { status: number }).status).toBe(LeaveStatus.REJECTED);
  });

  it('an edit and a cancel write one row each, with the changed members and the note as the reason', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    t.clock?.set(at('2026-10-05T10:05:00'));
    expect(
      (
        await api.update('E004', created.id, {
          reason: 'Family',
          expected_updated_at: created.updated_at,
        })
      ).status,
    ).toBe(200);
    t.clock?.set(at('2026-10-05T10:10:00'));
    expect((await api.cancel('E004', created.id, { note: 'Plans changed' })).status).toBe(200);
    const rows = await auditRows(created.id);
    expect(rows.map((row) => [row.action, row.reason])).toStrictEqual([
      ['leave.request', null],
      ['leave.update', null],
      ['leave.cancel', 'Plans changed'],
    ]);
    expect(rows[1]).toMatchObject({
      before_data: { reason: null },
      after_data: { reason: 'Family' },
    });
    expect(rows[2]).toMatchObject({
      before_data: { status: LeaveStatus.PENDING },
      after_data: { status: LeaveStatus.CANCELLED },
    });
  });

  it('Scenario: A refused approval writes nothing — Ma Hnin’s own leave answers 422 self_approval', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E002', start: '2026-10-08' });
    const res = await api.approve('E002', id);
    expect(res.status).toBe(422);
    expect(await auditRows(id)).toHaveLength(0);
  });

  it('a repeated decision answered 200 writes no second row', async () => {
    const created = leaveSchema.parse((await api.create('E004', body('2026-10-08'))).body);
    expect((await api.approve('E002', created.id)).status).toBe(200);
    expect((await api.approve('E002', created.id)).status).toBe(200);
    expect((await api.cancel('E002', created.id)).status).toBe(200);
    expect((await api.cancel('E002', created.id)).status).toBe(200);
    expect((await auditRows(created.id)).map((row) => row.action)).toStrictEqual([
      'leave.request',
      'leave.approve',
      'leave.cancel',
    ]);
  });
});

describe('add-leave-requests · leave · A leave carries the names it is shown with', () => {
  it('Scenario: An approved leave of an archived type keeps its names in the read of one leave, with the employee’s', async () => {
    const company = await t.prisma.companies.findFirstOrThrow();
    const training = await t.prisma.leave_types.create({
      data: {
        id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e91',
        company_id: company.id,
        name_mm: 'သင်တန်းခွင့်',
        name_en: 'Training',
        is_paid: true,
        sort_order: 9,
      },
    });
    const id = await leaveRow(t.prisma, {
      employee: 'E004',
      start: '2026-10-01',
      status: LeaveStatus.APPROVED,
      typeId: training.id,
    });
    await t.prisma.leave_types.update({
      where: { id: training.id },
      data: { archived_at: at('2026-10-04T09:00:00') },
    });
    for (const [caller, path] of [
      ['E004', `/leaves/${id}`],
      ['E002', `/leaves/${id}`],
    ] as const) {
      const res = await api.call('get', caller, path);
      expect(res.status).toBe(200);
      const leave = leaveSchema.parse(res.body);
      expect(leave.leave_type).toStrictEqual({
        id: training.id,
        name_mm: 'သင်တန်းခွင့်',
        name_en: 'Training',
        is_paid: true,
      });
      expect(leave.employee).toMatchObject({ id: E.E004, name_en: 'Ko Aung' });
    }
    // hard-delete: CG-TEST-09 — the leave of this test, so its type can go
    await t.prisma.leaves.deleteMany();
    // hard-delete: CG-TEST-09 — a leave type made by this test only
    await t.prisma.leave_types.delete({ where: { id: training.id } });
  });
});
