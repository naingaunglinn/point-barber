import { randomUUID } from 'node:crypto';

import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ProblemException } from '../src/common/http/problem.exception.js';
import { ReceivableLedger, ReceivableLedgerRegistry } from '../src/modules/cash-closing/index.js';
import {
  FakeReceivableLedger,
  buildClosedDay,
  convertMustReturn,
  insertCashOut,
  insertCashReturn,
  reasonId,
} from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 5.5 — POST /v1/cash-outs/:id/cancel (spec "A cash out is cancelled, never deleted …" and
// "Editing or cancelling a staff advance …"). Monday 05/Oct/2026 10:00 AM. U Kyaw Zin (E001) is Admin with
// `receivable.issue`; Ma Hnin (E002) Manager at B3; the advance's employee is Ko Aung (E004), never the caller.
const { branches, users } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
let ledger: FakeReceivableLedger;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
}, 60_000);
afterAll(() => s.close());
beforeEach(() => {
  ledger = new FakeReceivableLedger();
  s.app.get(ReceivableLedgerRegistry).use(ledger as unknown as ReceivableLedger);
});

const cancel = async (who: FixturePerson, id: string, reason: unknown = 'Typed twice') => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  return s.http
    .post(`/api/v1/cash-outs/${id}/cancel`)
    .set('Cookie', known)
    .send(reason === null ? {} : { reason });
};

async function createExpense(): Promise<string> {
  const known = cookies.get('E002') ?? (await s.signIn('E002')).cookie;
  cookies.set('E002', known);
  const res = await s.http
    .post('/api/v1/cash-outs')
    .set('Cookie', known)
    .set('Idempotency-Key', randomUUID())
    .send({
      branch_id: branches.B3,
      reason_id: await reasonId(s.prisma, 'Staff meal'),
      amount: 3_500,
    });
  expect(res.status).toBe(201);
  return res.body.id;
}

const problem = (res: Response) => [res.status, res.body.code];
const stored = (id: string) => s.prisma.cash_outs.findUniqueOrThrow({ where: { id } });
const cancelAudits = (id: string) =>
  s.prisma.audit_events.findMany({ where: { entity_id: id, action: 'cash_out.cancel' } });

describe('5.5 · cancel of an ordinary cash out', () => {
  it('a typing mistake: 200 cancelled with its reason, the expense soft-deleted with the reason, one audit row', async () => {
    const id = await createExpense();
    const res = await cancel('E002', id);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ state: 'cancelled', cancel_reason: 'Typed twice' });
    const expenses = await s.prisma.expenses.findMany({ where: { cash_out_id: id } });
    expect(expenses.map((e) => [e.deleted_at !== null, e.deletion_reason])).toStrictEqual([
      [true, 'Cash out cancelled — Typed twice'],
    ]);
    const audits = await cancelAudits(id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ reason: 'Typed twice', actor_user_id: users.E002 });
  });

  it('cancelling twice is 200, cancelled_at is unchanged and no second audit row is written', async () => {
    const id = await createExpense();
    await cancel('E002', id);
    const first = (await stored(id)).cancelled_at;
    const again = await cancel('E002', id, 'Again');
    expect(again.status).toBe(200);
    expect((await stored(id)).cancelled_at).toStrictEqual(first);
    expect((await stored(id)).cancel_reason).toBe('Typed twice');
    expect(await cancelAudits(id)).toHaveLength(1);
  });

  it('no reason is 400 reason_required on reason; a closed day is 422 day_closed; nothing changes', async () => {
    const id = await createExpense();
    for (const body of ['', null, '  ']) {
      const res = await cancel('E002', id, body);
      expect(problem(res)).toStrictEqual([400, 'reason_required']);
      expect(res.body.errors[0].field).toBe('reason');
    }
    await buildClosedDay(s.prisma, branches.B3, '2026-10-03');
    const old = await insertCashOut(s.prisma, { date: '2026-10-03' });
    expect(problem(await cancel('E002', old))).toStrictEqual([422, 'day_closed']);
    expect((await stored(old)).cancelled_at).toBeNull();
    expect((await stored(id)).cancelled_at).toBeNull();
  });

  it('a Manager of another branch and a Barber are 403, an unknown id is 404', async () => {
    const id = await createExpense();
    expect(problem(await cancel('E003', id))).toStrictEqual([403, 'forbidden']);
    expect(problem(await cancel('E004', id))).toStrictEqual([403, 'forbidden']);
    expect(problem(await cancel('E002', randomUUID()))).toStrictEqual([404, 'not_found']);
  });
});

describe('5.5 · a must-return cash out', () => {
  it('with an active return it is 409 cash_out_has_returns with the count; after the return is cancelled it is 200', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const returned = await insertCashReturn(s.prisma, { cashOutId: id });
    const res = await cancel('E002', id);
    expect(problem(res)).toStrictEqual([409, 'cash_out_has_returns']);
    expect(res.body.context).toMatchObject({ count: 1 });
    await s.prisma.cash_returns.update({
      where: { id: returned },
      data: {
        cancelled_at: new Date(NOW),
        cancelled_by_user_id: users.E002,
        cancel_reason: 'Wrong cash out',
      },
    });
    expect((await cancel('E002', id)).status).toBe(200);
  });

  it('a cash out already charged to expense is 409 cash_out_converted with the conversion expense', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const conversion = await convertMustReturn(s.app, s.prisma, id, 60_000n);
    const res = await cancel('E002', id);
    expect(problem(res)).toStrictEqual([409, 'cash_out_converted']);
    expect(res.body.context).toMatchObject({ expense_id: conversion });
    expect((await stored(id)).cancelled_at).toBeNull();
  });
});

describe('5.5 · a staff advance is cancelled through the ledger', () => {
  const advance = () => insertCashOut(s.prisma, { reason: 'Salary advance', amount: 30_000n });

  it('a Manager without receivable.issue is 403 forbidden naming receivable.issue; the ledger is not called', async () => {
    const id = await advance();
    const res = await cancel('E002', id);
    expect(problem(res)).toStrictEqual([403, 'forbidden']);
    expect(res.body.context).toMatchObject({ required: 'receivable.issue' });
    expect(ledger.calls).toStrictEqual([]);
  });

  it('U Kyaw Zin cancels: the ledger is called with the cash out, him and the reason; the answer is 200 cancelled', async () => {
    const id = await advance();
    const res = await cancel('E001', id, 'Paid twice');
    expect(res.status).toBe(200);
    expect(res.body.state).toBe('cancelled');
    expect(ledger.calls).toStrictEqual([
      {
        method: 'cancelForCashOut',
        cash_out_id: id,
        actor_user_id: users.E001,
        reason: 'Paid twice',
      },
    ]);
  });

  it('receivable_in_use and self_action from the ledger pass through and the cash out stays active', async () => {
    const id = await advance();
    for (const [code, status] of [
      [ErrorCode.RECEIVABLE_IN_USE, 409],
      [ErrorCode.SELF_ACTION, 422],
    ] as const) {
      ledger.failNextWith(new ProblemException(code, status));
      expect(problem(await cancel('E001', id))).toStrictEqual([status, code]);
      expect((await stored(id)).cancelled_at).toBeNull();
    }
  });
});
