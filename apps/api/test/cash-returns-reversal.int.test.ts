import { randomUUID } from 'node:crypto';

import { businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  buildClosedDay,
  convertMustReturn,
  insertCashOut,
  insertCashReturn,
} from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 6.3 — the reversal of a return against a cash out already charged to expense, and the
// cancel of a return (spec "A return against a cash out already charged to expense …" and "A cash return is
// cancelled with a reason …"). The clock stands in November, so the sessions are signed in at that time.
// Ma Hnin (E002) is Manager at B3, Ko Zaw (E003) Manager at B1.
const { branches, users } = FIXTURE_IDS;
const NOW = '2026-11-03T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
}, 60_000);
afterAll(() => s.close());

const post = async (
  who: FixturePerson,
  path: string,
  body: object,
  key?: string,
): Promise<Response> => {
  const known = cookies.get(who) ?? (await s.signIn(who, { at: new Date(NOW) })).cookie;
  cookies.set(who, known);
  const req = s.http.post(`/api/v1${path}`).set('Cookie', known);
  return (key === undefined ? req : req.set('Idempotency-Key', key)).send(body);
};
const giveBack = (who: FixturePerson, id: string, body: object) =>
  post(who, `/cash-outs/${id}/returns`, body, randomUUID());
const cancelReturn = (who: FixturePerson, id: string, reason: unknown = 'Wrong cash out') =>
  post(who, `/cash-returns/${id}/cancel`, { reason });

const problem = (res: Response) => [res.status, res.body.code];
const stored = (id: string) => s.prisma.cash_outs.findUniqueOrThrow({ where: { id } });
const reversals = (cashOutId: string) =>
  s.prisma.expenses.findMany({ where: { source: 6, cash_returns: { cash_out_id: cashOutId } } });

/** ⑧ 60,000 of 05/Oct with 20,000 returned that day, charged to a 40,000 expense dated 31/Oct. */
async function converted(): Promise<{ id: string; conversion: string }> {
  const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
  await insertCashReturn(s.prisma, { cashOutId: id, amount: 20_000n });
  return { id, conversion: await convertMustReturn(s.app, s.prisma, id, 40_000n) };
}

describe('6.3 · the reversal', () => {
  it('the month after: a source-6 row of -40,000 dated the return day, a warning, settled, the months net to 0', async () => {
    const { id, conversion } = await converted();
    const res = await giveBack('E002', id, { amount: 40_000, returned_at: NOW });
    expect(res.status).toBe(201);
    const [row, ...rest] = await reversals(id);
    expect(rest).toHaveLength(0);
    expect(row).toMatchObject({
      amount: -40_000n,
      branch_id: branches.B3,
      status: 2,
      original_expense_id: conversion,
    });
    expect(businessDateOf(row?.expense_date as Date)).toBe('2026-11-03');
    expect(res.body.warnings).toStrictEqual([
      { code: 'charged_to_expense', params: { expense_id: row?.id } },
    ]);
    expect((await stored(id)).settled_at?.getTime()).toBe(new Date(NOW).getTime());
  });

  it('cash back in another drawer: the reversal keeps the cash out branch, the return keeps B1', async () => {
    const { id } = await converted();
    const res = await giveBack('E003', id, { branch_id: branches.B1, amount: 40_000 });
    expect(res.status).toBe(201);
    expect((await reversals(id)).map((row) => row.branch_id)).toStrictEqual([branches.B3]);
    const [ret] = await s.prisma.cash_returns.findMany({
      where: { cash_out_id: id, branch_id: branches.B1 },
    });
    expect(ret?.received_by_user_id).toBe(users.E003);
  });

  it('a part stays charged to expense; an unconverted cash out writes no expense and no warning', async () => {
    const { id } = await converted();
    const part = await giveBack('E002', id, { amount: 10_000 });
    expect(part.body).toMatchObject({ outstanding_amount: 30_000, state: 'charged_to_expense' });
    expect((await reversals(id)).map((row) => row.amount)).toStrictEqual([-10_000n]);
    const plain = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 5_000n });
    const none = await giveBack('E002', plain, { amount: 1_000 });
    expect(none.body.warnings).toBeUndefined();
    expect(await reversals(plain)).toHaveLength(0);
  });
});

describe('6.3 · the cancel of a return', () => {
  it('a wrong return: 200, reason stored, the cash out outstanding again; a repeat is 200 with one audit row', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const made = await giveBack('E002', id, { amount: 60_000 });
    expect(made.body.state).toBe('returned');
    const [ret] = await s.prisma.cash_returns.findMany({ where: { cash_out_id: id } });
    const res = await cancelReturn('E002', ret?.id as string);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      outstanding_amount: 60_000,
      state: 'outstanding',
      settled_at: null,
    });
    expect(res.body.returns).toStrictEqual([]);
    const row = await s.prisma.cash_returns.findUniqueOrThrow({ where: { id: ret?.id as string } });
    expect(row.cancel_reason).toBe('Wrong cash out');
    expect((await cancelReturn('E002', ret?.id as string, 'Again')).status).toBe(200);
    const audits = await s.prisma.audit_events.findMany({
      where: { entity_id: ret?.id, action: 'cash_return.cancel' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ reason: 'Wrong cash out', branch_id: branches.B3 });
  });

  it('a return with a reversal: the reversal is soft-deleted with the reason and settled_at is cleared', async () => {
    const { id } = await converted();
    await giveBack('E002', id, { amount: 40_000 });
    const [ret] = await s.prisma.cash_returns.findMany({
      where: { cash_out_id: id, business_date: new Date('2026-11-03T00:00:00Z') },
    });
    expect((await cancelReturn('E002', ret?.id as string)).status).toBe(200);
    const [rev] = await reversals(id);
    expect(rev?.deletion_reason).toBe('Cash return cancelled — Wrong cash out');
    expect(rev?.deleted_at).not.toBeNull();
    expect((await stored(id)).settled_at).toBeNull();
  });

  it('a return counted in the conversion has no reversal: 409 cash_out_converted with the conversion expense', async () => {
    const { id, conversion } = await converted();
    const [ret] = await s.prisma.cash_returns.findMany({ where: { cash_out_id: id } });
    const res = await cancelReturn('E002', ret?.id as string);
    expect(problem(res)).toStrictEqual([409, 'cash_out_converted']);
    expect(res.body.context).toMatchObject({ expense_id: conversion });
  });

  it('a closed returning day is 422, a blank reason 400, another branch Manager 403', async () => {
    await buildClosedDay(s.prisma, branches.B3, '2026-10-20');
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, date: '2026-10-20' });
    const old = await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-10-20' });
    expect(problem(await cancelReturn('E002', old))).toStrictEqual([422, 'day_closed']);
    const open = await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-11-03' });
    const blank = await cancelReturn('E002', open, '');
    expect(problem(blank)).toStrictEqual([400, 'reason_required']);
    expect(blank.body.errors[0].field).toBe('reason');
    expect(problem(await cancelReturn('E003', open))).toStrictEqual([403, 'forbidden']);
  });
});
