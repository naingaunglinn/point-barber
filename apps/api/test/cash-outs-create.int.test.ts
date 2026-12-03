import { randomUUID } from 'node:crypto';

import { CashOutAccountingType, ScopeType, cashOutSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { Expenses } from '../src/modules/finance/index.js';
import { DailyClosingsRepository } from '../src/modules/cash-closing/repositories/daily-closings.repository.js';
import { buildClosedDay, reasonId } from './builders/cash-closing.js';
import { assignRole } from './helpers/roles.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 4.1a, 4.1b and 4.2 — POST /v1/cash-outs for the types 1, 3 and 4 (spec "A cash out
// is recorded …", "The time of a cash out …", "Every cash-out write takes the day lock …", "An EXPENSE cash out
// writes …", "The fields of a cash out …", "The writes are branch data …", idempotency). Monday 05/Oct/2026
// 10:00 AM. Ma Hnin (E002) is Manager at B3, Ko Zaw (E003) Manager at B1, Ko Aung (E004) a Barber, U Kyaw Zin (E001)
// the Admin. Ko Naing (E009) is a DISABLED user.
const { branches, users } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
}, 60_000);
afterAll(() => s.close());

beforeEach(() => {
  vi.restoreAllMocks();
});

const cookie = async (who: FixturePerson): Promise<string> => {
  const known = cookies.get(who);
  if (known !== undefined) return known;
  const { cookie: fresh } = await s.signIn(who);
  cookies.set(who, fresh);
  return fresh;
};

const post = async (
  who: FixturePerson,
  body: Record<string, unknown>,
  key: string | null = randomUUID(),
): Promise<Response> => {
  const req = s.http.post('/api/v1/cash-outs').set('Cookie', await cookie(who));
  return (key === null ? req : req.set('Idempotency-Key', key)).send(body);
};

const record = async (
  who: FixturePerson,
  reason: string,
  extra: Record<string, unknown> = {},
  branch: string = branches.B3,
): Promise<Response> =>
  post(who, {
    branch_id: branch,
    reason_id: await reasonId(s.prisma, reason),
    amount: 3_500,
    ...extra,
  });

const first = (res: Response) => [res.body.errors?.[0]?.field, res.body.errors?.[0]?.code];
const problem = (res: Response) => [res.status, res.body.code];

describe('4.1a · the four types and their rows (spec "A cash out is recorded …")', () => {
  it('a staff meal: 201, type 1, the expense row written with it, state done', async () => {
    const res = await record('E002', 'Staff meal', { note: 'Lunch for 3 barbers' });
    expect(res.status).toBe(201);
    const cashOut = cashOutSchema.parse(res.body);
    expect(cashOut).toMatchObject({
      accounting_type: 1,
      amount: 3_500,
      business_date: '2026-10-05',
      note: 'Lunch for 3 barbers',
      recorded_by: { user_id: users.E002 },
      state: 'done',
      outstanding_amount: 0,
      employee: null,
      employee_hidden: false,
    });
    const expense = await s.prisma.expenses.findFirstOrThrow({
      where: { cash_out_id: cashOut.id },
    });
    const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({
      where: { name_en: 'Staff meal' },
    });
    expect(expense).toMatchObject({
      source: 2,
      status: 2,
      amount: 3_500n,
      branch_id: branches.B3,
      category_id: reason.expense_category_id,
      description_mm: 'Lunch for 3 barbers',
      paid_via: null,
      requested_by_user_id: users.E002,
      approved_by_user_id: users.E002,
    });
    expect(expense.expense_date.getTime()).toBe(new Date('2026-10-05T00:00:00Z').getTime());
    expect(cashOut.expense_id).toBe(expense.id);
  });

  it('electricity by the Admin at B3: the expense is in the category of the reason', async () => {
    const res = await record('E001', 'Electricity', { amount: 45_000, note: 'October bill' });
    expect(res.status).toBe(201);
    const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({
      where: { name_en: 'Electricity' },
    });
    const expense = await s.prisma.expenses.findFirstOrThrow({
      where: { cash_out_id: res.body.id },
    });
    expect(expense).toMatchObject({ amount: 45_000n, category_id: reason.expense_category_id });
  });

  it('the home-service transport reason writes into the system category', async () => {
    const res = await record('E002', 'Home-service transport', { amount: 6_000 });
    expect(res.status).toBe(201);
    const expense = await s.prisma.expenses.findFirstOrThrow({
      where: { cash_out_id: res.body.id },
      include: { expense_categories: true },
    });
    expect(expense.expense_categories.system_code).not.toBeNull();
    expect(expense.amount).toBe(6_000n);
  });

  it('a bank deposit: type 3, no expense, no receivable, state done', async () => {
    const res = await record('E002', 'Bank deposit', { amount: 200_000 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      accounting_type: 3,
      expense_id: null,
      receivable_id: null,
      state: 'done',
    });
    expect(await s.prisma.expenses.count({ where: { cash_out_id: res.body.id } })).toBe(0);
  });

  it('a stored type is a snapshot: renaming the reason does not rewrite it', async () => {
    const res = await record('E002', 'Staff meal');
    await s.prisma.cash_out_reasons.update({
      where: { id: await reasonId(s.prisma, 'Staff meal') },
      data: { name_en: 'Staff lunch' },
    });
    const stored = await s.prisma.cash_outs.findUniqueOrThrow({ where: { id: res.body.id } });
    expect(stored.accounting_type).toBe(CashOutAccountingType.EXPENSE);
    await s.prisma.cash_out_reasons.update({
      where: { id: await reasonId(s.prisma, 'Staff lunch') },
      data: { name_en: 'Staff meal' },
    });
  });
});

describe('4.1a · the reason and the amount', () => {
  it('an inactive and an archived reason are 422 reason_inactive and write nothing', async () => {
    const inactive = await reasonId(s.prisma, 'Electricity');
    await s.prisma.cash_out_reasons.update({ where: { id: inactive }, data: { status: 0 } });
    const before = await s.prisma.cash_outs.count();
    expect(problem(await record('E002', 'Electricity', { amount: 45_000 }))).toStrictEqual([
      422,
      'reason_inactive',
    ]);
    await s.prisma.cash_out_reasons.update({ where: { id: inactive }, data: { status: 1 } });

    const archived = await reasonId(s.prisma, 'Bank deposit');
    await s.prisma.cash_out_reasons.update({
      where: { id: archived },
      data: { archived_at: new Date(NOW) },
    });
    expect(problem(await record('E002', 'Bank deposit'))).toStrictEqual([422, 'reason_inactive']);
    await s.prisma.cash_out_reasons.update({
      where: { id: archived },
      data: { archived_at: null },
    });
    expect(await s.prisma.cash_outs.count()).toBe(before);
  });

  it('an unknown reason is 400 validation on reason_id', async () => {
    const res = await post('E002', {
      branch_id: branches.B3,
      reason_id: randomUUID(),
      amount: 3_500,
    });
    expect([res.status, res.body.code, first(res)[0]]).toStrictEqual([
      400,
      'validation',
      'reason_id',
    ]);
  });

  it('amount 1 and 1,000,000,000 pass; 0, 1,000,000,001 and 3500.5 are refused with their Zod names', async () => {
    const before = await s.prisma.cash_outs.count();
    expect((await record('E002', 'Bank deposit', { amount: 1 })).status).toBe(201);
    expect((await record('E002', 'Bank deposit', { amount: 1_000_000_000 })).status).toBe(201);
    for (const [amount, code] of [
      [0, 'too_small'],
      [1_000_000_001, 'too_big'],
      [3_500.5, 'invalid_type'],
    ] as const) {
      const res = await record('E002', 'Bank deposit', { amount });
      expect([res.status, res.body.code, first(res)]).toStrictEqual([
        400,
        'validation',
        ['amount', code],
      ]);
    }
    expect(await s.prisma.cash_outs.count()).toBe(before + 2);
  });

  it('one transaction: a failing expense write leaves neither a cash out nor an expense', async () => {
    vi.spyOn(s.app.get(Expenses), 'postCashOut').mockRejectedValueOnce(new Error('boom'));
    const before = [await s.prisma.cash_outs.count(), await s.prisma.expenses.count()];
    const res = await record('E002', 'Staff meal');
    expect(problem(res)).toStrictEqual([500, 'internal_error']);
    expect([await s.prisma.cash_outs.count(), await s.prisma.expenses.count()]).toStrictEqual(
      before,
    );
  });
});

describe('4.1b · the time and the Myanmar midnight (spec "The time of a cash out …")', () => {
  it('without occurred_at the time is now', async () => {
    const res = await record('E002', 'Staff meal');
    expect(res.body.occurred_at).toBe(NOW);
    expect(res.body.business_date).toBe('2026-10-05');
  });

  it('five minutes ahead is 422 date_in_future and nothing is written', async () => {
    const before = await s.prisma.cash_outs.count();
    const res = await record('E002', 'Staff meal', { occurred_at: '2026-10-05T10:05:00+06:30' });
    expect(problem(res)).toStrictEqual([422, 'date_in_future']);
    expect(await s.prisma.cash_outs.count()).toBe(before);
  });

  it('yesterday evening of an open day is accepted with its own business date', async () => {
    const res = await record('E002', 'Staff meal', { occurred_at: '2026-10-04T19:30:00+06:30' });
    expect([res.status, res.body.business_date]).toStrictEqual([201, '2026-10-04']);
  });

  it('23:59 and 00:00 Myanmar time fall on different business dates (not the UTC date)', async () => {
    const late = await record('E002', 'Bank deposit', { occurred_at: '2026-10-03T23:59:00+06:30' });
    const midnight = await record('E002', 'Bank deposit', {
      occurred_at: '2026-10-04T00:00:00+06:30',
    });
    expect([late.body.business_date, midnight.body.business_date]).toStrictEqual([
      '2026-10-03',
      '2026-10-04',
    ]);
  });
});

describe('4.1b · the day lock (spec "Every cash-out write takes the day lock …")', () => {
  it('a closed day is 422 day_closed with its context; another branch is not affected; a reopened day takes the write', async () => {
    await buildClosedDay(s.prisma, branches.B3, '2026-09-20');
    const closed = await record('E002', 'Staff meal', { occurred_at: '2026-09-20T20:00:00+06:30' });
    expect(problem(closed)).toStrictEqual([422, 'day_closed']);
    expect(closed.body.context).toMatchObject({
      branch_id: branches.B3,
      business_date: '2026-09-20',
      closed_at: '2026-09-20T21:05:00+06:30',
      correction_path: 'reopen',
    });
    const other = await record(
      'E003',
      'Staff meal',
      { occurred_at: '2026-09-20T20:00:00+06:30' },
      branches.B1,
    );
    expect(other.status).toBe(201);

    await s.prisma.daily_closings.updateMany({
      where: { branch_id: branches.B3, business_date: new Date('2026-09-20T00:00:00Z') },
      data: { status: 1, closed_at: null, closed_by_user_id: null },
    });
    expect(
      (await record('E002', 'Staff meal', { occurred_at: '2026-09-20T20:00:00+06:30' })).status,
    ).toBe(201);
  });

  it('a close that holds the exclusive lock first wins: the waiting create answers day_closed', async () => {
    const reason = await reasonId(s.prisma, 'Staff meal');
    const sessionCookie = await cookie('E002');
    const before = await s.prisma.cash_outs.count();
    let pending: Promise<Response> | undefined;
    await s.prisma.$transaction(async (tx) => {
      await s.app.get(DailyClosingsRepository).lockDayExclusive(tx, branches.B3, '2026-09-21');
      pending = s.http
        .post('/api/v1/cash-outs')
        .set('Cookie', sessionCookie)
        .set('Idempotency-Key', randomUUID())
        .send({
          branch_id: branches.B3,
          reason_id: reason,
          amount: 3_500,
          occurred_at: '2026-09-21T09:00:00+06:30',
        })
        .then((res) => res);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await tx.daily_closings.create({
        data: {
          id: randomUUID(),
          branch_id: branches.B3,
          business_date: new Date('2026-09-21T00:00:00Z'),
          status: 2,
          counted_cash_amount: 0n,
          closed_at: new Date('2026-09-21T21:05:00+06:30'),
          closed_by_user_id: users.E001,
        },
      });
    });
    const res = await pending;
    expect(res === undefined ? null : problem(res)).toStrictEqual([422, 'day_closed']);
    expect(await s.prisma.cash_outs.count()).toBe(before);
  });
});

describe('4.1b · the taker of a must-return cash out (spec "The fields of a cash out …")', () => {
  it('a user taker and an expected date: 201 outstanding, age 0, no expense', async () => {
    const res = await record('E002', MUST_RETURN, {
      amount: 60_000,
      taken_by_user_id: users.E004,
      expected_return_date: '2026-10-06',
    });
    expect(res.status).toBe(201);
    expect(cashOutSchema.parse(res.body)).toMatchObject({
      accounting_type: 4,
      taken_by: { user_id: users.E004 },
      expected_return_date: '2026-10-06',
      outstanding_amount: 60_000,
      returned_amount: 0,
      state: 'outstanding',
      age_days: 0,
      expense_id: null,
    });
    expect(await s.prisma.expenses.count({ where: { cash_out_id: res.body.id } })).toBe(0);
  });

  it('a typed name is trimmed and stored; no date stays null', async () => {
    const res = await record('E002', MUST_RETURN, {
      amount: 30_000,
      taken_by_name: ' Driver Ko Lin ',
    });
    expect(res.status).toBe(201);
    expect(res.body.taken_by).toStrictEqual({ display_name: 'Driver Ko Lin' });
    expect(res.body.expected_return_date).toBeNull();
  });

  it('an unusable user id with a typed name stores the name and no user (disabled and unknown ids)', async () => {
    for (const userId of [users.E009, randomUUID()]) {
      const res = await record('E002', MUST_RETURN, {
        taken_by_user_id: userId,
        taken_by_name: 'Driver Ko Lin',
      });
      expect(res.status).toBe(201);
      expect(res.body.taken_by).toStrictEqual({ display_name: 'Driver Ko Lin' });
      const stored = await s.prisma.cash_outs.findUniqueOrThrow({ where: { id: res.body.id } });
      expect(stored.taken_by_user_id).toBeNull();
    }
  });

  it('no taker, a blank name and a DISABLED user are 422 taker_required', async () => {
    expect(problem(await record('E002', MUST_RETURN, { amount: 60_000 }))).toStrictEqual([
      422,
      'taker_required',
    ]);
    expect(problem(await record('E002', MUST_RETURN, { taken_by_name: '   ' }))).toStrictEqual([
      422,
      'taker_required',
    ]);
    expect(
      problem(await record('E002', MUST_RETURN, { taken_by_user_id: users.E009 })),
    ).toStrictEqual([422, 'taker_required']);
  });

  it('members of another type are 400 validation on the first offending member, in the spec order', async () => {
    const onMovement = await record('E002', 'Bank deposit', { taken_by_name: 'Ko Aung' });
    expect([onMovement.status, first(onMovement)[0]]).toStrictEqual([400, 'taken_by_name']);
    const both = await record('E002', 'Bank deposit', {
      expected_return_date: '2026-10-06',
      taken_by_name: 'Ko Aung',
    });
    expect(first(both)[0]).toBe('taken_by_name');
    const employee = await record('E002', MUST_RETURN, {
      taken_by_user_id: users.E004,
      employee_id: FIXTURE_IDS.employees.E004,
    });
    expect([employee.status, first(employee)[0]]).toStrictEqual([400, 'employee_id']);
  });
});

describe('4.1a · access and idempotency (spec "The writes are branch data …")', () => {
  it('a Manager at her own branch is 201; at another branch, a barber: 403 forbidden with cashout.create', async () => {
    expect((await record('E002', 'Staff meal')).status).toBe(201);
    const other = await record('E002', 'Staff meal', {}, branches.B1);
    expect(problem(other)).toStrictEqual([403, 'forbidden']);
    expect(other.body.context).toMatchObject({ required: 'cashout.create' });
    const barber = await record('E004', 'Staff meal');
    expect(problem(barber)).toStrictEqual([403, 'forbidden']);
    expect(barber.body.context).toMatchObject({ required: 'cashout.create' });
  });

  it('the Admin records at any branch', async () => {
    expect((await record('E001', 'Electricity', { amount: 45_000 }, branches.B2)).status).toBe(201);
  });

  it('a holder of another cashout code only (cashout.view) is refused with cashout.create', async () => {
    await assignRole(s.prisma, {
      name: 'Cash viewer',
      employeeId: FIXTURE_IDS.employees.E004,
      codes: ['cashout.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [branches.B3],
    });
    const res = await record('E004', 'Staff meal');
    expect(problem(res)).toStrictEqual([403, 'forbidden']);
    expect(res.body.context).toMatchObject({ required: 'cashout.create' });
  });

  it('no key is 400 idempotency_key_required', async () => {
    const res = await post(
      'E002',
      {
        branch_id: branches.B3,
        reason_id: await reasonId(s.prisma, 'Staff meal'),
        amount: 3_500,
      },
      null,
    );
    expect(problem(res)).toStrictEqual([400, 'idempotency_key_required']);
  });

  it('a double tap replays: 200, Idempotent-Replayed, one cash out, one expense, one audit row', async () => {
    const key = randomUUID();
    const body = {
      branch_id: branches.B3,
      reason_id: await reasonId(s.prisma, 'Staff meal'),
      amount: 3_700,
    };
    const firstRes = await post('E002', body, key);
    const second = await post('E002', body, key);
    expect([firstRes.status, second.status]).toStrictEqual([201, 200]);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.id).toBe(firstRes.body.id);
    expect(second.body.expense_id).toBe(firstRes.body.expense_id);
    expect(await s.prisma.cash_outs.count({ where: { client_request_id: key } })).toBe(1);
    expect(await s.prisma.expenses.count({ where: { cash_out_id: firstRes.body.id } })).toBe(1);
    expect(
      await s.prisma.audit_events.count({
        where: { source: 1, action: 'cash_out.create', entity_id: firstRes.body.id },
      }),
    ).toBe(1);
  });

  it('the same key with another amount is 422 idempotency_mismatch and the stored row is unchanged', async () => {
    const key = randomUUID();
    const reason_id = await reasonId(s.prisma, 'Staff meal');
    const original = await post('E002', { branch_id: branches.B3, reason_id, amount: 3_500 }, key);
    const other = await post('E002', { branch_id: branches.B3, reason_id, amount: 4_000 }, key);
    expect(problem(other)).toStrictEqual([422, 'idempotency_mismatch']);
    expect(
      (await s.prisma.cash_outs.findUniqueOrThrow({ where: { id: original.body.id } })).amount,
    ).toBe(3_500n);
  });

  it('two taps at once make exactly one row', async () => {
    const key = randomUUID();
    const body = {
      branch_id: branches.B3,
      reason_id: await reasonId(s.prisma, 'Bank deposit'),
      amount: 5_100,
    };
    const [a, b] = await Promise.all([post('E002', body, key), post('E002', body, key)]);
    expect(await s.prisma.cash_outs.count({ where: { client_request_id: key } })).toBe(1);
    expect([a.status, b.status].sort()).toSatisfy(
      (codes: number[]) => codes.includes(201) && (codes.includes(409) || codes.includes(200)),
    );
  });
});
