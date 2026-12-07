import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { DomainEvents } from '../src/common/events/domain-events.js';
import { ReceivableLedger, ReceivableLedgerRegistry } from '../src/modules/cash-closing/index.js';
import { Notifications } from '../src/modules/platform/index.js';
import { NotificationTypesSync } from '../src/modules/platform/notifications/notification-types-sync.js';
import {
  FakeReceivableLedger,
  buildClosedDay,
  insertCashOut,
  insertCashReturn,
  reasonId,
} from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 8.2, 8.3 and 8.4 — the realtime events of every write (rooms, members, no amount, none
// on a refusal), the notifications of a cancel, and the application audit rows ("Cash-out events reach the branch
// rooms …", "Cancelling and the month-end conversion notify …", "Every cash-out write leaves its audit rows …").
// Monday 05/Oct/2026 10:00 AM. Ma Hnin (E002) is Manager at B3, Ko Zaw (E003) Manager at B1, U Kyaw Zin (E001) Admin.
const { branches, users, employees } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';
const NAMES = [
  'cash_out.created',
  'cash_out.updated',
  'cash_return.created',
  'cash_return.cancelled',
  'expense.updated',
];

let s: SeededApp;
const seen: { name: string; rooms?: readonly string[]; payload: Record<string, unknown> }[] = [];
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
  s.app
    .get(ReceivableLedgerRegistry)
    .use(new FakeReceivableLedger() as unknown as ReceivableLedger);
  await s.app.get(TransactionRunner).run((tx) => s.app.get(NotificationTypesSync).run(tx));
  for (const name of NAMES) {
    s.app.get(DomainEvents).on(name, (event) => {
      seen.push({ name, rooms: event.rooms, payload: { ...event.payload } });
    });
  }
}, 60_000);
afterAll(() => s.close());

const send = async (
  who: FixturePerson,
  path: string,
  body: object,
  method: 'post' | 'patch' = 'post',
  key?: string,
): Promise<Response> => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  const req = s.http[method](`/api/v1${path}`).set('Cookie', cookie);
  return (key === undefined ? req : req.set('Idempotency-Key', key)).send(body);
};
/** Domain events run as background tasks after the commit: wait for the burst to end. */
const settle = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 300));
};
const mark = (): number => seen.length;
const since = (from: number, name?: string) =>
  seen.slice(from).filter((event) => name === undefined || event.name === name);
const notices = (cashOutId: string) =>
  s.prisma.notifications.findMany({
    where: { entity_id: cashOutId, notification_types: { code: 'cash_out.cancelled' } },
  });
const auditsOf = (entityId: string, action?: string) =>
  s.prisma.audit_events.findMany({
    where: { entity_id: entityId, ...(action === undefined ? {} : { action }) },
  });

describe('8.2 · events', () => {
  it('a create delivers cash_out.created and expense.updated to the branch room, with no amount', async () => {
    const from = mark();
    const res = await send(
      'E002',
      '/cash-outs',
      {
        branch_id: branches.B3,
        reason_id: await reasonId(s.prisma, 'Staff meal'),
        amount: 3_500,
      },
      'post',
      randomUUID(),
    );
    expect(res.status).toBe(201);
    await settle();
    const [created] = since(from, 'cash_out.created');
    expect(created?.rooms).toStrictEqual([`branch:${branches.B3}`]);
    expect(created?.payload).toMatchObject({
      accounting_type: 1,
      state: 'done',
      cash_out_id: res.body.id,
    });
    expect(Object.keys(created?.payload ?? {})).not.toContain('amount');
    expect(since(from, 'expense.updated')[0]?.payload).toMatchObject({
      source: 2,
      change: 'created',
    });
  });

  it('a return into another drawer reaches both rooms; the cash out update reaches its own', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const from = mark();
    const res = await send(
      'E003',
      `/cash-outs/${id}/returns`,
      { branch_id: branches.B1, amount: 20_000 },
      'post',
      randomUUID(),
    );
    expect(res.status).toBe(201);
    await settle();
    expect(since(from, 'cash_return.created')[0]?.rooms).toStrictEqual([
      `branch:${branches.B1}`,
      `branch:${branches.B3}`,
    ]);
    expect(since(from, 'cash_out.updated')[0]).toMatchObject({
      rooms: [`branch:${branches.B3}`],
      payload: { state: 'outstanding' },
    });
  });

  it('a refusal (day_closed) delivers nothing', async () => {
    await buildClosedDay(s.prisma, branches.B3, '2026-10-03');
    const from = mark();
    const res = await send(
      'E002',
      '/cash-outs',
      {
        branch_id: branches.B3,
        reason_id: await reasonId(s.prisma, 'Staff meal'),
        amount: 3_500,
        occurred_at: '2026-10-03T10:00:00+06:30',
      },
      'post',
      randomUUID(),
    );
    expect(res.status).toBe(422);
    await settle();
    expect(since(from)).toStrictEqual([]);
  });
});

describe('8.3 · notifications of a cancel', () => {
  it('a cash-out cancel notifies U Kyaw Zin and not the actor', async () => {
    const id = await insertCashOut(s.prisma, { amount: 3_500n, date: '2026-10-05' });
    expect((await send('E002', `/cash-outs/${id}/cancel`, { reason: 'Typed twice' })).status).toBe(
      200,
    );
    await settle();
    const rows = await notices(id);
    expect(rows.map((row) => row.user_id)).toStrictEqual([users.E001]);
    expect(rows[0]?.payload).toMatchObject({ kind: 'cash_out', accounting_type: 1, amount: 3_500 });
    expect(rows[0]?.link_path).toBe(`/finance/cash-outs?open=${id}`);
  });

  it('a return cancel carries kind return, the return amount and no note', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const returnId = await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-10-05' });
    expect(
      (await send('E002', `/cash-returns/${returnId}/cancel`, { reason: 'Wrong cash out' })).status,
    ).toBe(200);
    await settle();
    const [row] = await notices(id);
    expect(row?.user_id).toBe(users.E001);
    expect(row?.payload).toMatchObject({ kind: 'return', amount: 20_000, cash_out_id: id });
    expect(JSON.stringify(row?.payload)).not.toContain('Wrong cash out');
  });

  it('a cancelled staff advance names nobody', async () => {
    // U Kyaw Zin is the only company-scope holder of cashout.view and the only receivable.issue holder, so he is
    // both the one who cancels and the one the notice would go to; `exclude_actor` (true) leaves no row. The
    // payload the cancel hands to `Notifications.emit` is what the scenario describes, so read it there.
    const emit = vi.spyOn(s.app.get(Notifications), 'emit');
    const id = await insertCashOut(s.prisma, { reason: 'Salary advance', amount: 30_000n });
    await s.prisma.cash_outs.update({ where: { id }, data: { note: 'Rent' } });
    expect((await send('E001', `/cash-outs/${id}/cancel`, { reason: 'Mistake' })).status).toBe(200);
    await settle();
    const sent = emit.mock.calls.filter(
      ([code, input]) => code === 'cash_out.cancelled' && input.entity_id === id,
    );
    emit.mockRestore();
    expect(sent).toHaveLength(1);
    const payload = sent[0]?.[1].payload;
    expect(payload).toMatchObject({ accounting_type: 2, amount: 30_000 });
    expect(JSON.stringify(payload)).not.toMatch(/employee|Rent|Ko Aung/);
    expect(await notices(id)).toStrictEqual([]);
  });
});

describe('8.4 · audit', () => {
  it('create, edit with a reason, cancel: one application row each, the trigger rows come from the database', async () => {
    const res = await send(
      'E002',
      '/cash-outs',
      {
        branch_id: branches.B3,
        reason_id: await reasonId(s.prisma, 'Staff meal'),
        amount: 4_500,
      },
      'post',
      randomUUID(),
    );
    const id = res.body.id as string;
    const created = (await auditsOf(id, 'cash_out.create'))[0];
    expect(created).toMatchObject({ source: 1, branch_id: branches.B3, entity_type: 'cash_outs' });
    expect((await auditsOf(id)).filter((row) => row.source === 2).length).toBeGreaterThan(0);

    const edit = await send(
      'E002',
      `/cash-outs/${id}`,
      { amount: 4_000, edit_reason: 'Entered wrong amount' },
      'patch',
    );
    expect(edit.status).toBe(200);
    expect((await auditsOf(id, 'cash_out.update')).map((row) => row.reason)).toStrictEqual([
      'Entered wrong amount',
    ]);

    // An unchanged edit, a repeated cancel and a replay write no application row.
    await send('E002', `/cash-outs/${id}`, { amount: 4_000, edit_reason: 'Again' }, 'patch');
    expect(await auditsOf(id, 'cash_out.update')).toHaveLength(1);
    await send('E002', `/cash-outs/${id}/cancel`, { reason: 'Typed twice' });
    await send('E002', `/cash-outs/${id}/cancel`, { reason: 'Typed twice' });
    expect(await auditsOf(id, 'cash_out.cancel')).toHaveLength(1);
  });

  it('a return create and its cancel carry the returning branch; a refusal and a replay write none', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const key = randomUUID();
    const made = await send(
      'E003',
      `/cash-outs/${id}/returns`,
      { branch_id: branches.B1, amount: 10_000 },
      'post',
      key,
    );
    await send(
      'E003',
      `/cash-outs/${id}/returns`,
      { branch_id: branches.B1, amount: 10_000 },
      'post',
      key,
    );
    const refused = await send(
      'E003',
      `/cash-outs/${id}/returns`,
      { branch_id: branches.B1, amount: 90_000 },
      'post',
      randomUUID(),
    );
    expect(refused.status).toBe(422);
    const returnId = (await s.prisma.cash_returns.findFirstOrThrow({ where: { cash_out_id: id } }))
      .id;
    expect(made.status).toBe(201);
    expect(await auditsOf(returnId, 'cash_return.create')).toHaveLength(1);
    expect((await auditsOf(returnId, 'cash_return.create'))[0]?.branch_id).toBe(branches.B1);
    await send('E003', `/cash-returns/${returnId}/cancel`, { reason: 'Wrong cash out' });
    expect((await auditsOf(returnId, 'cash_return.cancel'))[0]).toMatchObject({
      reason: 'Wrong cash out',
      branch_id: branches.B1,
    });
    expect(employees.E004).toBeDefined();
  });
});
