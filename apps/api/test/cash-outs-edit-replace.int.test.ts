import { randomUUID } from 'node:crypto';

import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { ProblemException } from '../src/common/http/problem.exception.js';
import { ReceivableLedger, ReceivableLedgerRegistry } from '../src/modules/cash-closing/index.js';
import {
  FakeReceivableLedger,
  insertCashOut,
  insertCashReturn,
  reasonId,
} from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 5.3 — the edit of an EXPENSE cash out (replacement), of a must-return cash out (returns
// stay consistent) and of a staff advance (through the ledger). Monday 05/Oct/2026 10:00 AM. U Kyaw Zin (E001) is
// Admin (`receivable.issue`); Ma Hnin (E002) Manager at B3. The advance's employee is Ko Aung (E004), never the
// signed-in caller, so no rule about one's own record applies; the ledger's `self_action` is the fake's answer.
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

const patch = async (
  who: FixturePerson,
  id: string,
  body: Record<string, unknown>,
): Promise<Response> => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  return s.http.patch(`/api/v1/cash-outs/${id}`).set('Cookie', known).send(body);
};

async function createExpense(reason = 'Staff meal', amount = 3_500): Promise<string> {
  const known = cookies.get('E002') ?? (await s.signIn('E002')).cookie;
  cookies.set('E002', known);
  const res = await s.http
    .post('/api/v1/cash-outs')
    .set('Cookie', known)
    .set('Idempotency-Key', randomUUID())
    .send({ branch_id: branches.B3, reason_id: await reasonId(s.prisma, reason), amount });
  expect(res.status).toBe(201);
  return res.body.id;
}

const problem = (res: Response) => [res.status, res.body.code];
const stored = (id: string) => s.prisma.cash_outs.findUniqueOrThrow({ where: { id } });
const categoryOf = async (reason: string) =>
  (await s.prisma.cash_out_reasons.findFirstOrThrow({ where: { name_en: reason } }))
    .expense_category_id as string;
const live = (id: string) =>
  s.prisma.expenses.findMany({ where: { cash_out_id: id, deleted_at: null } });

describe('5.3 · the replacement of the expense of a type 1 cash out', () => {
  it('another reason of the same type: the new expense is in the new reason category, the old one is soft-deleted', async () => {
    const id = await createExpense();
    const res = await patch('E002', id, {
      reason_id: await reasonId(s.prisma, 'Electricity'),
      edit_reason: 'Wrong reason',
    });
    expect(res.status).toBe(200);
    const [row, ...rest] = await live(id);
    expect(rest).toHaveLength(0);
    expect(row?.category_id).toBe(await categoryOf('Electricity'));
    expect(res.body.expense_id).toBe(row?.id);
    const old = await s.prisma.expenses.findMany({
      where: { cash_out_id: id, deleted_at: { not: null } },
    });
    expect(old.map((e) => e.deletion_reason)).toStrictEqual(['Cash out edited — Wrong reason']);
  });

  it('the category of the reason changed meanwhile: an amount edit writes the new row in the current category', async () => {
    const id = await createExpense();
    const before = await categoryOf('Staff meal');
    const electricity = await categoryOf('Electricity');
    await s.prisma.cash_out_reasons.updateMany({
      where: { name_en: 'Staff meal' },
      data: { expense_category_id: electricity },
    });
    try {
      const res = await patch('E002', id, { amount: 4_000, edit_reason: 'Entered wrong amount' });
      expect(res.status).toBe(200);
      const rows = await live(id);
      expect(rows.map((e) => [e.amount, e.category_id])).toStrictEqual([[4_000n, electricity]]);
    } finally {
      await s.prisma.cash_out_reasons.updateMany({
        where: { name_en: 'Staff meal' },
        data: { expense_category_id: before },
      });
    }
  });

  it('a reason whose category is archived: the amount edit is 200 and the row goes into the archived category', async () => {
    const id = await createExpense('Electricity', 45_000);
    const category = await categoryOf('Electricity');
    await s.prisma.expense_categories.update({
      where: { id: category },
      data: { status: 0, archived_at: new Date(NOW) },
    });
    try {
      const res = await patch('E002', id, { amount: 50_000, edit_reason: 'Entered wrong amount' });
      expect(res.status).toBe(200);
      expect((await live(id)).map((e) => [e.amount, e.category_id])).toStrictEqual([
        [50_000n, category],
      ]);
    } finally {
      await s.prisma.expense_categories.update({
        where: { id: category },
        data: { status: 1, archived_at: null },
      });
    }
  });

  it('unchanged values replace nothing: the same expense stays live and no audit row is written', async () => {
    const id = await createExpense();
    const [first] = await live(id);
    const res = await patch('E002', id, { amount: 3_500, edit_reason: 'Check' });
    expect(res.status).toBe(200);
    expect((await live(id)).map((e) => e.id)).toStrictEqual([first?.id]);
    expect(
      await s.prisma.audit_events.count({ where: { entity_id: id, action: 'cash_out.update' } }),
    ).toBe(0);
  });
});

describe('5.3 · a must-return cash out keeps its returns consistent', () => {
  async function owed(): Promise<string> {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    await insertCashReturn(s.prisma, { cashOutId: id, amount: 20_000n });
    return id;
  }

  it('an amount below the active returns is 422 amount_below_returned with the returned amount', async () => {
    const id = await owed();
    const res = await patch('E002', id, { amount: 15_000, edit_reason: 'Typed too much' });
    expect(problem(res)).toStrictEqual([422, 'amount_below_returned']);
    expect(res.body.context).toMatchObject({ returned_amount: 20_000 });
    expect((await stored(id)).amount).toBe(60_000n);
  });

  it('an amount equal to what came back settles it; raised again it is outstanding', async () => {
    const id = await owed();
    const settled = await patch('E002', id, { amount: 20_000, edit_reason: 'Counted again' });
    expect(settled.status).toBe(200);
    expect(settled.body).toMatchObject({ outstanding_amount: 0, state: 'returned' });
    expect((await stored(id)).settled_at?.toISOString()).toBe('2026-10-05T03:30:00.000Z');
    const raised = await patch('E002', id, { amount: 25_000, edit_reason: 'Counted again' });
    expect(raised.body).toMatchObject({ outstanding_amount: 5_000, state: 'outstanding' });
    expect((await stored(id)).settled_at).toBeNull();
  });

  it('a taker removed is 422 taker_required; a new typed taker is stored trimmed', async () => {
    const id = await owed();
    const removed = await patch('E002', id, {
      taken_by_user_id: null,
      taken_by_name: null,
      edit_reason: 'Who',
    });
    expect(problem(removed)).toStrictEqual([422, 'taker_required']);
    const renamed = await patch('E002', id, { taken_by_name: '  Ko Lin Lin ', edit_reason: 'Who' });
    expect(renamed.status).toBe(200);
    expect((await stored(id)).taken_by_name).toBe('Ko Lin Lin');
  });
});

describe('5.3 · the edit of a staff advance goes through the ledger', () => {
  const advance = () => insertCashOut(s.prisma, { reason: 'Salary advance', amount: 30_000n });

  it('a Manager without receivable.issue is 403 forbidden naming receivable.issue and the ledger is not called', async () => {
    const id = await advance();
    const res = await patch('E002', id, { note: 'Rent', edit_reason: 'Clearer' });
    expect(problem(res)).toStrictEqual([403, 'forbidden']);
    expect(res.body.context).toMatchObject({ required: 'receivable.issue' });
    expect(ledger.calls).toStrictEqual([]);
  });

  it('a changed note reaches the ledger once with the note and the editor', async () => {
    const id = await advance();
    const res = await patch('E001', id, { note: 'Rent and bus fare', edit_reason: 'Clearer' });
    expect(res.status).toBe(200);
    expect(res.body.note).toBe('Rent and bus fare');
    expect(ledger.calls).toStrictEqual([
      {
        method: 'updateReasonForCashOut',
        cash_out_id: id,
        reason: 'Rent and bus fare',
        actor_user_id: users.E001,
      },
    ]);
  });

  it('the amount and another date are 422 use_cancel before the ledger is called; the same date is 200', async () => {
    const id = await advance();
    for (const body of [{ amount: 25_000 }, { occurred_at: '2026-10-04T09:00:00+06:30' }]) {
      const res = await patch('E001', id, { ...body, edit_reason: 'Wrong' });
      expect(problem(res)).toStrictEqual([422, 'use_cancel']);
    }
    expect(ledger.calls).toStrictEqual([]);
    const same = await patch('E001', id, {
      occurred_at: '2026-10-05T09:30:00+06:30',
      edit_reason: 'Time',
    });
    expect(same.status).toBe(200);
    expect(ledger.calls).toStrictEqual([]);
  });

  it('the ledger invalid_transition and self_action pass through and the note is unchanged', async () => {
    const id = await advance();
    for (const [code, status] of [
      [ErrorCode.INVALID_TRANSITION, 409],
      [ErrorCode.SELF_ACTION, 422],
    ] as const) {
      ledger.failNextWith(new ProblemException(code, status));
      const res = await patch('E001', id, { note: 'Changed', edit_reason: 'Clearer' });
      expect(problem(res)).toStrictEqual([status, code]);
      expect((await stored(id)).note).toBeNull();
    }
  });
});
