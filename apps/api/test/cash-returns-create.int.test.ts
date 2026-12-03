import { randomUUID } from 'node:crypto';

import { cashOutReducedSchema, cashOutSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildClosedDay, insertCashOut, insertCashReturn } from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 6.1 — POST /v1/cash-outs/:id/returns (spec "A cash return is recorded against an
// outstanding must-return cash out" and "A return may enter another drawer …"). Monday 05/Oct/2026 10:00 AM.
// Ma Hnin (E002) is Manager at B3, Ko Zaw (E003) Manager at B1, Ko Aung (E004) a Barber with no cash-out code.
const { branches, users } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const AT = '2026-10-05T09:30:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
}, 60_000);
afterAll(() => s.close());

const giveBack = async (
  who: FixturePerson,
  id: string,
  body: Record<string, unknown>,
  key: string = randomUUID(),
): Promise<Response> => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  return s.http
    .post(`/api/v1/cash-outs/${id}/returns`)
    .set('Cookie', known)
    .set('Idempotency-Key', key)
    .send(body);
};

const owed = (amount = 60_000n) => insertCashOut(s.prisma, { reason: MUST_RETURN, amount });
const problem = (res: Response) => [res.status, res.body.code];
const stored = (id: string) => s.prisma.cash_outs.findUniqueOrThrow({ where: { id } });
const rows = (id: string) => s.prisma.cash_returns.findMany({ where: { cash_out_id: id } });

describe('6.1 · the amounts', () => {
  it('a partial and then the last return: 201 each, the amounts follow, the last one settles at its own time', async () => {
    const id = await owed();
    const first = await giveBack('E002', id, { amount: 20_000, returned_at: AT });
    expect(first.status).toBe(201);
    expect(cashOutSchema.parse(first.body)).toMatchObject({
      returned_amount: 20_000,
      outstanding_amount: 40_000,
      settled_at: null,
    });
    const [row] = await rows(id);
    expect(row).toMatchObject({ received_by_user_id: users.E002, branch_id: branches.B3 });
    const last = await giveBack('E002', id, { amount: 40_000, returned_at: AT });
    expect(last.body).toMatchObject({ outstanding_amount: 0, state: 'returned' });
    expect((await stored(id)).settled_at?.getTime()).toBe(new Date(AT).getTime());
  });

  it('too much is 422 return_exceeds_outstanding with the outstanding amount and no row', async () => {
    const id = await owed();
    const res = await giveBack('E002', id, { amount: 60_001 });
    expect(problem(res)).toStrictEqual([422, 'return_exceeds_outstanding']);
    expect(res.body.context).toMatchObject({ outstanding_amount: 60_000 });
    expect(await rows(id)).toHaveLength(0);
  });

  it('a plain expense is 422 not_must_return; a cancelled must-return cash out is 409 invalid_transition', async () => {
    expect(
      problem(await giveBack('E002', await insertCashOut(s.prisma), { amount: 1_000 })),
    ).toStrictEqual([422, 'not_must_return']);
    const cancelled = await insertCashOut(s.prisma, { reason: MUST_RETURN, cancelled: true });
    expect(problem(await giveBack('E002', cancelled, { amount: 1_000 }))).toStrictEqual([
      409,
      'invalid_transition',
    ]);
  });
});

describe('6.1 · the time and the day', () => {
  it('a closed returning day is 422 day_closed and a time in the future is 422 date_in_future; nothing is written', async () => {
    await buildClosedDay(s.prisma, branches.B3, '2026-10-03');
    const id = await owed();
    const closed = await giveBack('E002', id, {
      amount: 1_000,
      returned_at: '2026-10-03T09:30:00+06:30',
    });
    expect(problem(closed)).toStrictEqual([422, 'day_closed']);
    const future = await giveBack('E002', id, {
      amount: 1_000,
      returned_at: '2026-10-05T10:05:00+06:30',
    });
    expect(problem(future)).toStrictEqual([422, 'date_in_future']);
    expect(await rows(id)).toHaveLength(0);
  });

  it('the day lock is the returning branch: B3 closed, B1 open, Ko Zaw into B1 is 201', async () => {
    const id = await owed();
    const res = await giveBack('E003', id, {
      branch_id: branches.B1,
      amount: 1_000,
      returned_at: '2026-10-03T09:30:00+06:30',
    });
    expect(res.status).toBe(201);
  });
});

describe('6.1 · idempotency', () => {
  it('a replay is 200 with Idempotent-Replayed and one row; another amount under the key is 422; no key is 400', async () => {
    const id = await owed();
    const key = randomUUID();
    const body = { amount: 5_000, returned_at: AT };
    expect((await giveBack('E002', id, body, key)).status).toBe(201);
    const again = await giveBack('E002', id, body, key);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(await rows(id)).toHaveLength(1);
    expect(problem(await giveBack('E002', id, { amount: 6_000 }, key))).toStrictEqual([
      422,
      'idempotency_mismatch',
    ]);
    const known = cookies.get('E002') as string;
    const none = await s.http
      .post(`/api/v1/cash-outs/${id}/returns`)
      .set('Cookie', known)
      .send(body);
    expect(problem(none)).toStrictEqual([400, 'idempotency_key_required']);
  });
});

describe('6.1 · the reach and the answer', () => {
  it('Ma Hnin at home gets the full cash out', async () => {
    const res = await giveBack('E002', await owed(), { amount: 1_000 });
    expect(res.body.reduced).toBeUndefined();
    expect(cashOutSchema.parse(res.body).amount).toBe(60_000);
  });

  it('Ko Zaw into B1 gets the reduced answer: only his own B1 return, no amount, reason, note or people', async () => {
    const id = await owed();
    await insertCashReturn(s.prisma, { cashOutId: id, amount: 10_000n });
    const res = await giveBack('E003', id, {
      branch_id: branches.B1,
      amount: 20_000,
      returned_at: AT,
    });
    expect(res.status).toBe(201);
    const reduced = cashOutReducedSchema.parse(res.body);
    expect(reduced).toMatchObject({
      branch_id: branches.B3,
      outstanding_amount: 30_000,
      reduced: true,
    });
    expect(reduced.returns.map((ret) => ret.branch_id)).toStrictEqual([branches.B1]);
    expect(Object.keys(res.body)).not.toContain('amount');
    const [own] = await s.prisma.cash_returns.findMany({
      where: { cash_out_id: id, branch_id: branches.B1 },
    });
    expect(own?.received_by_user_id).toBe(users.E003);
  });

  it('Ma Hnin into B1 and Ko Aung (no code) are 403 forbidden naming cashout.return', async () => {
    const id = await owed();
    for (const [who, extra] of [
      ['E002', { branch_id: branches.B1 }],
      ['E004', {}],
    ] as const) {
      const res = await giveBack(who, id, { amount: 1_000, ...extra });
      expect(problem(res)).toStrictEqual([403, 'forbidden']);
      expect(res.body.context).toMatchObject({ required: 'cashout.return' });
    }
    expect(await rows(id)).toHaveLength(0);
  });
});
