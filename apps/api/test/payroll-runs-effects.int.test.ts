import { AuditSource, ScopeType, moneyMember, payrollRunUpdated, userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { buildFinalizedRun } from './builders/commission.js';
import { payrollRunsHttp, type PayrollRunsHttp } from './helpers/payroll-runs-http.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-payroll-runs task 2.9 — what a create and a cancel leave behind (spec "Each run change is audited and
// announced by id and status only" · API-RT-02 · P5-RULE-19). Monday 05/Oct/2026 10:00 AM. U Kyaw Zin is the
// only company-scope holder of a payroll code; Ko Zaw holds all four at B1 only; Ko Aung holds none.
const { employees, users, branches } = FIXTURE_IDS;

let s: SeededApp;
let api: PayrollRunsHttp;
const received: DomainEvent[] = [];

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  api = payrollRunsHttp(s);
  s.app.get(DomainEvents).on('payroll.run_updated', (event) => {
    received.push(event);
  });
  await assignRole(s.prisma, {
    name: 'Payroll editor',
    employeeId: employees.E003,
    codes: ['payroll.view', 'payroll.create', 'payroll.update', 'payroll.delete'],
    scope: ScopeType.BRANCHES,
    branchIds: [branches.B1],
  });
});
afterAll(() => s.close());

beforeEach(async () => {
  received.length = 0;
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.payroll_runs.deleteMany();
});

const delivered = async (): Promise<DomainEvent[]> => {
  await s.app.get(BackgroundTasks).drain();
  return [...received];
};
const audits = (action: string, id: string) =>
  s.prisma.audit_events.findMany({ where: { action, entity_id: id, source: AuditSource.APP } });
const SEPTEMBER = { period_start: '2026-09-01', period_end: '2026-09-30' };

describe('create (spec "Create is audited and announced", "No amount in the payload")', () => {
  it('writes one payroll.run_create row on no branch, by the caller', async () => {
    const res = await api.post('E001', '', SEPTEMBER);
    const [row, ...more] = await audits('payroll.run_create', res.body.id);
    expect(more).toHaveLength(0);
    expect([row?.branch_id, row?.entity_type, row?.actor_user_id]).toStrictEqual([
      null,
      'payroll_runs',
      users.E001,
    ]);
    expect(row?.after_data).toMatchObject({ status: 1, period_start: '2026-09-01' });
  });

  it('announces the run to the user room of U Kyaw Zin only, with four members and no amount', async () => {
    const res = await api.post('E001', '', SEPTEMBER);
    const [event, ...more] = await delivered();
    expect(more).toHaveLength(0);
    expect(event?.name).toBe('payroll.run_updated');
    expect([...(event?.rooms ?? [])]).toStrictEqual([userRoom(users.E001)]);
    expect(event?.payload).toStrictEqual({
      run_id: res.body.id,
      status: 1,
      period_start: '2026-09-01',
      period_end: '2026-09-30',
    });
    expect(payrollRunUpdated.payload.safeParse(event?.payload).success).toBe(true);
    expect(Object.keys(event?.payload ?? {}).filter((name) => moneyMember(name, 1))).toStrictEqual(
      [],
    );
  });

  it('a refused request (branch scope, overlap, invalid period) writes no audit row and no event', async () => {
    await api.post('E001', '', SEPTEMBER);
    await delivered();
    received.length = 0;
    const before = await s.prisma.audit_events.count({ where: { action: 'payroll.run_create' } });
    const refused = [
      await api.post('E003', '', { period_start: '2026-10-01', period_end: '2026-10-31' }),
      await api.post('E001', '', SEPTEMBER),
      await api.post('E001', '', { period_start: '2026-10-01', period_end: '2026-10-30' }),
      await api.post('E004', '', { period_start: '2026-10-01', period_end: '2026-10-31' }),
    ];
    expect(refused.map((res) => res.status)).toStrictEqual([403, 409, 422, 403]);
    expect(await s.prisma.audit_events.count({ where: { action: 'payroll.run_create' } })).toBe(
      before,
    );
    expect(await delivered()).toHaveLength(0);
  });
});

describe('cancel (spec "Each run change is audited…")', () => {
  it('announces status 0 to the same rooms; a repeat and a refused cancel deliver nothing', async () => {
    const run = await buildFinalizedRun(s.prisma, { status: 2 });
    const finalized = await buildFinalizedRun(s.prisma, {
      status: 3,
      start: '2026-08-01',
      end: '2026-08-31',
    });
    await api.post('E001', `/${run}/cancel`, { reason: 'Test' });
    const [event, ...more] = await delivered();
    expect(more).toHaveLength(0);
    expect([event?.payload, [...(event?.rooms ?? [])]]).toStrictEqual([
      { run_id: run, status: 0, period_start: '2026-09-01', period_end: '2026-09-30' },
      [userRoom(users.E001)],
    ]);
    received.length = 0;
    await api.post('E001', `/${run}/cancel`, { reason: 'Again' });
    const refused = await api.post('E001', `/${finalized}/cancel`, { reason: 'Test' });
    expect(refused.status).toBe(409);
    expect(await delivered()).toHaveLength(0);
    expect(await audits('payroll.cancel', finalized)).toHaveLength(0);
  });
});
