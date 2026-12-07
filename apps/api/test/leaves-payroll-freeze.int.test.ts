import { type Leave, LeaveStatus, businessDateOf, leaveSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildFinalizedRun } from './builders/commission.js';
import { leaveRow } from './builders/leaves.js';
import { body, leavesHttp, type LeavesHttp } from './helpers/leaves-http.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-leave-requests task 3.14 — leave "A finalized payroll period freezes its leave" (P2-RULE-09 · D-LV-02 ·
// P5-RULE-10 · API-IDEM-06 · design D5). A FINALIZED run covers 01/Sep – 30/Sep/2026; Monday 05/Oct/2026 10:00 AM,
// so the 7-day bound is 28/Sep. Ko Min (E005) is a Barber at B3, Ma Hnin (E002) the B3 Manager.
const at = (local: string) => new Date(`${local}+06:30`);
const KO_MIN = FIXTURE_IDS.employees.E005;
let t: SeededApp;
let api: LeavesHttp;
let runId: string;

beforeAll(async () => {
  t = await startSeededApp({ now: at('2026-10-05T10:00:00') });
  api = await leavesHttp(t, ['E001', 'E002', 'E005']);
  runId = await buildFinalizedRun(t.prisma, { start: '2026-09-01', end: '2026-09-30', status: 3 });
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  t.clock?.set(at('2026-10-05T10:00:00'));
  // hard-delete: CG-TEST-09 — every test builds the leaves it reads
  await t.prisma.leaves.deleteMany();
});

const problemOf = (answer: { body: unknown }) => answer.body as Record<string, unknown>;
const frozen = {
  code: 'payroll_finalized',
  context: {
    employee_id: KO_MIN,
    run_id: expect.any(String) as unknown,
    period: { start: '2026-09-01', end: '2026-09-30' },
    status: 3,
  },
};

describe('add-leave-requests · leave · A finalized payroll period freezes its leave', () => {
  it('Scenario: Back-dated sick leave in a closed month — 423 with the full context, nothing written', async () => {
    const res = await api.create('E005', body('2026-09-29', { end_date: '2026-09-30' }));
    expect(res.status).toBe(423);
    expect(problemOf(res)).toMatchObject(frozen);
    expect((problemOf(res).context as { run_id: string }).run_id).toBe(runId);
    expect(await t.prisma.leaves.count()).toBe(0);
  });

  it('Scenario: One date inside is enough — 30/Sep – 01/Oct is 423, 01/Oct – 02/Oct is 201', async () => {
    const inside = await api.create('E005', body('2026-09-30', { end_date: '2026-10-01' }));
    expect(inside.status).toBe(423);
    expect(problemOf(inside)).toMatchObject(frozen);
    const outside = await api.create('E005', body('2026-10-01', { end_date: '2026-10-02' }));
    expect(outside.status).toBe(201);
  });

  it('Scenario: An edit into the period — 423 and the leave keeps its start date', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-10-01' });
    const stored = leaveSchema.parse((await api.read('E005', id)).body);
    const res = await api.update('E005', id, {
      start_date: '2026-09-30',
      expected_updated_at: stored.updated_at,
    });
    expect(res.status).toBe(423);
    expect(problemOf(res)).toMatchObject(frozen);
    const row = await t.prisma.leaves.findUniqueOrThrow({ where: { id } });
    expect(businessDateOf(row.start_date)).toBe('2026-10-01');
  });

  it('an edit of a leave that already lies in the period is refused too (the old range counts)', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-09-29' });
    const stored = leaveSchema.parse((await api.read('E005', id)).body);
    const res = await api.update('E005', id, {
      start_date: '2026-10-02',
      end_date: '2026-10-02',
      expected_updated_at: stored.updated_at,
    });
    expect(res.status).toBe(423);
  });

  it('Scenario: Cancelling an approved leave of a paid month — 423 and the leave stays APPROVED', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-09-29',
      status: LeaveStatus.APPROVED,
    });
    const res = await api.cancel('E002', id);
    expect(res.status).toBe(423);
    expect(problemOf(res)).toMatchObject(frozen);
    expect((await t.prisma.leaves.findUniqueOrThrow({ where: { id } })).status).toBe(
      LeaveStatus.APPROVED,
    );
  });

  it('a decision on a pending leave of the period is 423 too, and nothing changes', async () => {
    const id = await leaveRow(t.prisma, { employee: 'E005', start: '2026-09-29' });
    const approve = await api.approve('E002', id);
    expect(approve.status).toBe(423);
    const reject = await api.reject('E002', id, { decision_note: 'Too late' });
    expect(reject.status).toBe(423);
    expect((await t.prisma.leaves.findUniqueOrThrow({ where: { id } })).status).toBe(
      LeaveStatus.PENDING,
    );
  });

  it('Scenario: a repeated approve of an APPROVED leave in the period is 200, answered before the check', async () => {
    const id = await leaveRow(t.prisma, {
      employee: 'E005',
      start: '2026-09-29',
      status: LeaveStatus.APPROVED,
    });
    const res = await api.approve('E002', id);
    expect(res.status).toBe(200);
    expect((res.body as Leave).status).toBe(LeaveStatus.APPROVED);
    const again = await api.cancel(
      'E002',
      await leaveRow(t.prisma, {
        employee: 'E005',
        start: '2026-09-28',
        status: LeaveStatus.CANCELLED,
      }),
    );
    expect(again.status).toBe(200);
  });
});
