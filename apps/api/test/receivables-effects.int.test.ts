import { randomUUID } from 'node:crypto';

import {
  AuditSource,
  ReceivableKind,
  moneyMember,
  receivableChanged,
  userRoom,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { buildReceivable } from './builders/receivables.js';
import { type ReceivablesHttp, receivablesHttp } from './helpers/receivables-http.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-receivables task 3.5 (audit and event; the notification waits for add-notifications-inbox) — what an
// issue, a change and a repayment leave behind (spec "Each receivable write leaves one audit row…",
// "`receivable.changed` goes to the employee and the pay-data holders…"). Monday 05/Oct/2026 10:00 AM.
const { employees, branches, users } = FIXTURE_IDS;

let s: SeededApp;
let api: ReceivablesHttp;
const received: DomainEvent[] = [];

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  api = receivablesHttp(s);
  s.app.get(DomainEvents).on('receivable.changed', (event) => {
    received.push(event);
  });
});
afterAll(() => s.close());

beforeEach(async () => {
  received.length = 0;
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.employee_receivable_repayments.deleteMany();
  // hard-delete: CG-TEST-09 — clears the test tables before each case
  await s.prisma.employee_receivables.deleteMany();
});

const issue = async (key: string = randomUUID(), employeeId: string = employees.E004) =>
  api.post(
    'E001',
    '',
    {
      employee_id: employeeId,
      kind: ReceivableKind.SALARY_ADVANCE,
      principal_amount: 50_000,
      reason: 'October rent',
    },
    key,
  );
const delivered = async (): Promise<DomainEvent[]> => {
  await s.app.get(BackgroundTasks).drain();
  return [...received];
};
const audits = (action: string, id: string, source: number = AuditSource.APP) =>
  s.prisma.audit_events.findMany({ where: { action, entity_id: id, source } });

describe('audit (spec "Each receivable write leaves one audit row…")', () => {
  it("issue: one receivable.issue row on Ko Aung's primary branch B3 with kind and principal", async () => {
    const res = await issue();
    const [row, ...more] = await audits('receivable.issue', res.body.id);
    expect(more).toHaveLength(0);
    expect([row?.branch_id, row?.entity_type, row?.actor_user_id, row?.reason]).toStrictEqual([
      branches.B3,
      'employee_receivables',
      users.E001,
      'October rent',
    ]);
    expect(row?.after_data).toMatchObject({ kind: 1, principal_amount: 50_000, status: 1 });
    const trigger = await s.prisma.audit_events.count({
      where: {
        source: AuditSource.DB_TRIGGER,
        entity_type: 'employee_receivables',
        entity_id: res.body.id,
      },
    });
    expect(trigger).toBeGreaterThan(0);
  });

  it('a replay writes no second audit row', async () => {
    const key = randomUUID();
    const res = await issue(key);
    await issue(key);
    expect(await audits('receivable.issue', res.body.id)).toHaveLength(1);
  });

  it('an unchanged change writes none; a refused issue writes none', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: employees.E004,
      principal_amount: 20_000,
      installment_amount: 5_000,
    });
    const stamp = (await api.get('E001', `/${id}`)).body.updated_at as string;
    await api.patch('E001', `/${id}`, { installment_amount: 5_000, expected_updated_at: stamp });
    expect(await audits('receivable.update', id)).toHaveLength(0);
    const before = await s.prisma.audit_events.count({ where: { action: 'receivable.issue' } });
    expect((await issue(randomUUID(), employees.E001)).status).toBe(422);
    const after = await s.prisma.audit_events.count({ where: { action: 'receivable.issue' } });
    expect(after - before).toBe(0);
  });
});

describe('receivable.changed (spec "`receivable.changed` goes to…")', () => {
  it('an issue reaches exactly the user rooms of Ko Aung and U Kyaw Zin; status 1; no money member', async () => {
    const res = await issue();
    const [event, ...more] = await delivered();
    expect(more).toHaveLength(0);
    expect(event?.name).toBe('receivable.changed');
    expect([...(event?.rooms ?? [])].sort()).toStrictEqual(
      [userRoom(users.E004), userRoom(users.E001)].sort(),
    );
    expect(event?.payload).toStrictEqual({
      receivable_id: res.body.id,
      employee_id: employees.E004,
      status: 1,
    });
    expect(receivableChanged.payload.safeParse(event?.payload).success).toBe(true);
    expect(Object.keys(event?.payload ?? {}).filter((name) => moneyMember(name, 1))).toStrictEqual(
      [],
    );
  });

  it('a replay and a refused issue deliver nothing', async () => {
    const key = randomUUID();
    await issue(key);
    await delivered();
    received.length = 0;
    await issue(key);
    await issue(randomUUID(), employees.E009);
    expect(await delivered()).toHaveLength(0);
  });

  it('a repayment delivers one event with the new status', async () => {
    const id = await buildReceivable(s.prisma, {
      employee_id: employees.E004,
      principal_amount: 10_000,
    });
    await api.post('E001', `/${id}/repayments`, { amount: 10_000 }, randomUUID());
    const [event, ...more] = await delivered();
    expect(more).toHaveLength(0);
    expect(event?.payload).toMatchObject({ receivable_id: id, status: 2 });
  });
});
