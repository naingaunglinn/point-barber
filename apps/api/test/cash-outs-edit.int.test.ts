import { randomUUID } from 'node:crypto';

import { type Mmk, businessDateOf, cashOutSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { Expenses } from '../src/modules/finance/index.js';
import { buildClosedDay, insertCashOut, reasonId } from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 5.1 — PATCH /v1/cash-outs/:id for the types 1 and 3 (spec "A cash out is edited before
// its day is closed, with a reason"). Monday 05/Oct/2026 10:00 AM. Ma Hnin (E002) is Manager at B3, Ko Zaw (E003)
// Manager at B1, Ko Aung (E004) a Barber. The replacement cases of a must-return or an advance edit are task 5.3.
const { branches, users } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
}, 60_000);
afterAll(() => s.close());

const cookie = async (who: FixturePerson): Promise<string> => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  return known;
};

const patch = async (
  who: FixturePerson,
  id: string,
  body: Record<string, unknown>,
): Promise<Response> =>
  s.http
    .patch(`/api/v1/cash-outs/${id}`)
    .set('Cookie', await cookie(who))
    .send(body);

/** A ① cash out of 3,500 written by the real create route, so its expense row exists. */
async function createExpense(date = '2026-10-05', reason = 'Staff meal'): Promise<string> {
  const res = await s.http
    .post('/api/v1/cash-outs')
    .set('Cookie', await cookie('E002'))
    .set('Idempotency-Key', randomUUID())
    .send({
      branch_id: branches.B3,
      reason_id: await reasonId(s.prisma, reason),
      amount: 3_500,
      note: 'Lunch',
      occurred_at: `${date}T09:00:00+06:30`,
    });
  expect(res.status).toBe(201);
  return res.body.id;
}

const problem = (res: Response) => [res.status, res.body.code];
const stored = (id: string) => s.prisma.cash_outs.findUniqueOrThrow({ where: { id } });
const updateAudits = (id: string) =>
  s.prisma.audit_events.findMany({ where: { entity_id: id, action: 'cash_out.update' } });

describe('5.1 · an amount edit', () => {
  it('Ma Hnin edits 3,500 to 4,000 with a reason: 200, the expense replaced, one audit row with the reason', async () => {
    const id = await createExpense();
    const res = await patch('E002', id, {
      amount: 4_000,
      edit_reason: 'Entered wrong amount',
      occurred_at: '2026-10-05T10:00:00+06:30',
    });
    expect(res.status).toBe(200);
    expect(cashOutSchema.parse(res.body)).toMatchObject({ amount: 4_000, state: 'done' });
    const expenses = await s.prisma.expenses.findMany({
      where: { cash_out_id: id },
      orderBy: { created_at: 'asc' },
    });
    expect(expenses.map((row) => [row.amount, row.deleted_at !== null])).toStrictEqual([
      [3_500n, true],
      [4_000n, false],
    ]);
    expect(res.body.expense_id).toBe(expenses[1]?.id);
    const audits = await updateAudits(id);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ reason: 'Entered wrong amount', actor_user_id: users.E002 });
  });

  it('a note-only edit of a bank deposit (type 3) has no expense to replace', async () => {
    const id = await insertCashOut(s.prisma, { reason: 'Bank deposit', amount: 200_000n });
    const res = await patch('E001', id, { note: 'Counter A', edit_reason: 'Added the counter' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ note: 'Counter A', accounting_type: 3 });
  });

  it('a PATCH that changes no value writes nothing: 200, no audit row, the expense kept', async () => {
    const id = await createExpense();
    const res = await patch('E002', id, { amount: 3_500, edit_reason: 'Checked' });
    expect(res.status).toBe(200);
    expect(await updateAudits(id)).toHaveLength(0);
    expect(await s.prisma.expenses.count({ where: { cash_out_id: id } })).toBe(1);
  });
});

describe('5.1 · the reason of the edit and the reason of the cash out', () => {
  it('a missing or blank edit_reason is 400 reason_required on edit_reason and the row is unchanged', async () => {
    const id = await createExpense();
    for (const body of [{ amount: 9_000 }, { amount: 9_000, edit_reason: '  ' }]) {
      const res = await patch('E002', id, body);
      expect(problem(res)).toStrictEqual([400, 'reason_required']);
      expect(res.body.errors[0].field).toBe('edit_reason');
    }
    expect((await stored(id)).amount).toBe(3_500n);
  });

  it('another accounting type is 422 reason_type_change', async () => {
    const id = await createExpense();
    const res = await patch('E002', id, {
      reason_id: await reasonId(s.prisma, 'Bank deposit'),
      edit_reason: 'Wrong reason',
    });
    expect(problem(res)).toStrictEqual([422, 'reason_type_change']);
    expect((await stored(id)).accounting_type).toBe(1);
  });

  it('an inactive new reason is 422 reason_inactive', async () => {
    const id = await createExpense();
    const electricity = await reasonId(s.prisma, 'Electricity');
    await s.prisma.cash_out_reasons.update({ where: { id: electricity }, data: { status: 0 } });
    try {
      const res = await patch('E002', id, { reason_id: electricity, edit_reason: 'Bill' });
      expect(problem(res)).toStrictEqual([422, 'reason_inactive']);
    } finally {
      await s.prisma.cash_out_reasons.update({ where: { id: electricity }, data: { status: 1 } });
    }
  });

  it('a taker member on a plain expense is 400 validation on that field', async () => {
    const id = await createExpense();
    const res = await patch('E002', id, { taken_by_name: 'Ko Lin', edit_reason: 'Who took it' });
    expect(problem(res)).toStrictEqual([400, 'validation']);
    expect(res.body.errors[0].field).toBe('taken_by_name');
  });
});

describe('5.1 · the day, the state and the time', () => {
  it('a closed stored date and a closed new date are both 422 day_closed and nothing changes', async () => {
    await buildClosedDay(s.prisma, branches.B3, '2026-10-02');
    const old = await insertCashOut(s.prisma, { date: '2026-10-02' });
    const stored04 = await patch('E002', old, { amount: 4_000, edit_reason: 'Wrong amount' });
    expect(problem(stored04)).toStrictEqual([422, 'day_closed']);
    const open = await createExpense();
    const moved = await patch('E002', open, {
      occurred_at: '2026-10-02T20:00:00+06:30',
      edit_reason: 'Wrong day',
    });
    expect(problem(moved)).toStrictEqual([422, 'day_closed']);
    expect(businessDateOf((await stored(open)).business_date)).toBe('2026-10-05');
    expect((await stored(old)).amount).toBe(3_500n);
  });

  it('a cancelled cash out is 409 invalid_transition', async () => {
    const id = await insertCashOut(s.prisma, { cancelled: true });
    expect(problem(await patch('E002', id, { amount: 4_000, edit_reason: 'Late' }))).toStrictEqual([
      409,
      'invalid_transition',
    ]);
  });

  it('a cash out already charged to expense is 409 cash_out_converted with the conversion expense', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({
      where: { name_en: MUST_RETURN },
    });
    const conversion = await s.app.get(TransactionRunner).run((tx) =>
      s.app.get(Expenses).postMustReturn(tx, {
        cash_out_id: id,
        branch_id: branches.B3,
        category_id: reason.expense_category_id as string,
        amount: 60_000n as Mmk,
        expense_date: businessDateOf(new Date('2026-10-31T00:00:00Z')),
        recorded_by_user_id: users.E001,
      }),
    );
    await s.prisma.cash_outs.update({
      where: { id },
      data: { converted_expense_at: new Date(NOW) },
    });
    const res = await patch('E002', id, { amount: 5_000, edit_reason: 'Late' });
    expect(problem(res)).toStrictEqual([409, 'cash_out_converted']);
    expect(res.body.context).toMatchObject({ expense_id: conversion.id });
  });

  it('a time in the future is 422 date_in_future', async () => {
    const id = await createExpense();
    const res = await patch('E002', id, {
      occurred_at: '2026-10-05T10:05:00+06:30',
      edit_reason: 'Wrong time',
    });
    expect(problem(res)).toStrictEqual([422, 'date_in_future']);
  });

  it('the date changed under the editor: the second edit is 409 conflict and never writes the old date', async () => {
    const id = await createExpense();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The first editor holds the row, moves it to 04/Oct and commits after the second has read it.
    const first = s.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM cash_outs WHERE id = ${id}::uuid FOR UPDATE`;
      await held;
      await tx.cash_outs.update({
        where: { id },
        data: {
          business_date: new Date('2026-10-04T00:00:00Z'),
          occurred_at: new Date('2026-10-04T09:00:00+06:30'),
        },
      });
    });
    const second = patch('E002', id, { amount: 5_000, edit_reason: 'Wrong amount' });
    await new Promise((resolve) => setTimeout(resolve, 800));
    release();
    await first;
    const res = await second;
    expect(problem(res)).toStrictEqual([409, 'conflict']);
    expect((await stored(id)).amount).toBe(3_500n);
  }, 30_000);
});

describe('5.1 · who may edit', () => {
  it('a Manager of another branch and a Barber are 403, an unknown id is 404', async () => {
    const id = await createExpense();
    expect(problem(await patch('E003', id, { amount: 1, edit_reason: 'x' }))).toStrictEqual([
      403,
      'forbidden',
    ]);
    expect(problem(await patch('E004', id, { amount: 1, edit_reason: 'x' }))).toStrictEqual([
      403,
      'forbidden',
    ]);
    expect(
      problem(await patch('E002', randomUUID(), { amount: 1, edit_reason: 'x' })),
    ).toStrictEqual([404, 'not_found']);
  });
});
