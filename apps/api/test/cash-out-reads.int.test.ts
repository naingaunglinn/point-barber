import { randomUUID } from 'node:crypto';

import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ReceivableLedger, ReceivableLedgerRegistry } from '../src/modules/cash-closing/index.js';
import {
  FakeReceivableLedger,
  insertCashOut,
  insertCashReturn,
  reasonId,
} from './builders/cash-closing.js';
import { assignRole } from './helpers/roles.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns tasks 4.5 – 4.9 — the presenter's masking, the cash-out list and detail, "to be returned"
// and the returns list (spec "The cash-out list is scope-filtered …", "A person reads their own cash outs …", "Who
// took a staff advance is private …", "A cash out shows its state …", "\"To be returned\" lists …", "Cash returns
// are listed …"). Monday 12/Oct/2026 10:00 AM. Ma Hnin (E002) is Manager at B3, Ko Zaw (E003) Manager at B1, Ko Aung
// (E004) a Barber, Ko Min (E005) another one, E006 a staff member given roles by the test, U Kyaw Zin (E001) the Admin. Each describe uses its own dates.
const { branches, users, employees } = FIXTURE_IDS;
const NOW = '2026-10-12T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
let ledger: FakeReceivableLedger;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
  ledger = new FakeReceivableLedger();
  s.app.get(ReceivableLedgerRegistry).use(ledger as unknown as ReceivableLedger);
}, 60_000);
afterAll(() => s.close());

const get = async (who: FixturePerson, url: string): Promise<Response> => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  return s.http.get(`/api/v1${url}`).set('Cookie', known);
};
const ids = (res: Response): string[] => res.body.items.map((item: { id: string }) => item.id);
const problem = (res: Response) => [res.status, res.body.code];

/** A staff advance of 30,000 on `date` for Ko Aung with the note "Rent" and a receivable of the fake ledger. */
async function advance(date: string): Promise<string> {
  const id = await insertCashOut(s.prisma, { reason: 'Salary advance', amount: 30_000n, date });
  await s.prisma.cash_outs.update({ where: { id }, data: { note: 'Rent' } });
  await ledger.issueForCashOut(null, {
    cash_out_id: id,
    employee_id: employees.E004,
    kind: 1,
    principal_amount: 30_000n,
    installment_amount: null,
    repayment_start_date: null,
    issued_at: new Date(`${date}T10:00:00+06:30`),
    actor_user_id: users.E001,
  });
  return id;
}

describe('4.5 · the staff-advance taker is private, one serializer masks it (P7-RULE-01)', () => {
  let advanceId: string;
  beforeAll(async () => {
    advanceId = await advance('2026-10-01');
  });

  it('a Manager sees the amount, not the person, in the list and by id', async () => {
    const list = await get('E002', '/cash-outs?from=2026-10-01&to=2026-10-01');
    const byId = await get('E002', `/cash-outs/${advanceId}`);
    for (const row of [list.body.items[0], byId.body]) {
      expect(row).toMatchObject({
        amount: 30_000,
        accounting_type: 2,
        employee: null,
        note: null,
        employee_hidden: true,
      });
    }
    expect(byId.body.receivable_id).toBeNull();
  });

  it('the admin with receivable.issue sees the person, the note and the receivable', async () => {
    const res = await get('E001', `/cash-outs/${advanceId}`);
    expect(res.body).toMatchObject({ note: 'Rent', employee_hidden: false });
    expect(res.body.employee.id).toBe(employees.E004);
    expect(res.body.receivable_id).toBe(
      [...(await ledger.idsForCashOuts(null, [advanceId]))][0]?.[1],
    );
  });

  it('the employee sees their own advance with mine=true and by id', async () => {
    const res = await get('E004', '/cash-outs?mine=true&from=2026-10-01&to=2026-10-01');
    expect(res.body.items[0]).toMatchObject({ employee_hidden: false, note: 'Rent' });
    expect(res.body.items[0].employee.id).toBe(employees.E004);
    expect((await get('E004', `/cash-outs/${advanceId}`)).status).toBe(200);
  });

  it('a payroll.view holder at branch scope only is still masked', async () => {
    await assignRole(s.prisma, {
      name: 'Branch pay viewer',
      employeeId: employees.E006,
      codes: ['payroll.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [branches.B3],
    });
    await assignRole(s.prisma, {
      name: 'B3 cash out viewer',
      employeeId: employees.E006,
      codes: ['cashout.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [branches.B3],
    });
    const res = await get('E006', `/cash-outs/${advanceId}`);
    expect(res.body).toMatchObject({ employee: null, employee_hidden: true });
  });

  it('the employee_id filter needs a private code; q never matches a hidden note', async () => {
    const filtered = await get('E002', `/cash-outs?employee_id=${employees.E004}`);
    expect(problem(filtered)).toStrictEqual([403, 'forbidden']);
    expect(filtered.body.context).toMatchObject({ required: 'payroll.view' });
    const hidden = await get('E002', '/cash-outs?q=Rent&from=2026-10-01&to=2026-10-01');
    expect(ids(hidden)).not.toContain(advanceId);
    const admin = await get('E001', '/cash-outs?q=Rent&from=2026-10-01&to=2026-10-01');
    expect(ids(admin)).toContain(advanceId);
  });
});

describe('4.5 · state, amounts and the actions flags', () => {
  it('a partly returned must-return cash out: 20,000 back of 60,000, 7 days old, a return nested', async () => {
    const id = await insertCashOut(s.prisma, {
      reason: MUST_RETURN,
      amount: 60_000n,
      date: '2026-10-05',
    });
    await insertCashReturn(s.prisma, { cashOutId: id, date: '2026-10-06' });
    const res = await get('E002', `/cash-outs/${id}`);
    expect(res.body).toMatchObject({
      returned_amount: 20_000,
      outstanding_amount: 40_000,
      state: 'outstanding',
      age_days: 7,
      day_status: 1,
      actions: { can_edit: true, can_cancel: false, can_return: true },
    });
    expect(res.body.returns).toHaveLength(1);
    expect(res.body.returns[0]).toMatchObject({ cash_out_id: id, amount: 20_000 });
  });

  it('a plain expense is done with nothing outstanding', async () => {
    const id = await insertCashOut(s.prisma, { date: '2026-10-05' });
    const res = await get('E002', `/cash-outs/${id}`);
    expect(res.body).toMatchObject({
      state: 'done',
      returned_amount: 0,
      outstanding_amount: 0,
      age_days: null,
      actions: { can_edit: true, can_cancel: true, can_return: false },
    });
  });
});

describe('4.6 / 4.7 · the list and the detail', () => {
  const day = '2026-09-14';
  let expense: string;
  let transfer: string;
  let atB1: string;
  beforeAll(async () => {
    expense = await insertCashOut(s.prisma, { reason: 'Staff meal', date: day });
    await s.prisma.cash_outs.update({
      where: { id: expense },
      data: { note: 'Lunch for 3', occurred_at: new Date(`${day}T09:10:00+06:30`) },
    });
    transfer = await insertCashOut(s.prisma, {
      reason: 'Bank deposit',
      amount: 200_000n,
      date: day,
    });
    await s.prisma.cash_outs.update({
      where: { id: transfer },
      data: { occurred_at: new Date(`${day}T09:40:00+06:30`) },
    });
    atB1 = await insertCashOut(s.prisma, { reason: 'Electricity', branch: branches.B1, date: day });
    await s.prisma.cash_outs.update({
      where: { id: atB1 },
      data: { occurred_at: new Date(`${day}T09:50:00+06:30`) },
    });
  });
  const range = `from=${day}&to=${day}`;

  it('a branch Manager sees her branch, newest first, no cursor', async () => {
    const res = await get('E002', `/cash-outs?${range}`);
    expect(ids(res)).toStrictEqual([transfer, expense]);
    expect(res.body.next_cursor).toBeNull();
  });

  it('another branch asked for is an empty 200', async () => {
    const res = await get('E002', `/cash-outs?${range}&branch_id=${branches.B1}`);
    expect([res.status, ids(res)]).toStrictEqual([200, []]);
  });

  it('the admin sees all three, and the cursor pages without a repeat', async () => {
    const all = await get('E001', `/cash-outs?${range}`);
    expect(ids(all)).toStrictEqual([atB1, transfer, expense]);
    const one = await get('E001', `/cash-outs?${range}&limit=2`);
    expect(ids(one)).toStrictEqual([atB1, transfer]);
    const two = await get('E001', `/cash-outs?${range}&limit=2&cursor=${one.body.next_cursor}`);
    expect(ids(two)).toStrictEqual([expense]);
    expect(two.body.next_cursor).toBeNull();
  });

  it('the filters: type, reason and q on the note', async () => {
    const reason = await reasonId(s.prisma, 'Staff meal');
    expect(ids(await get('E001', `/cash-outs?${range}&accounting_type=3`))).toStrictEqual([
      transfer,
    ]);
    expect(ids(await get('E001', `/cash-outs?${range}&reason_id=${reason}`))).toStrictEqual([
      expense,
    ]);
    expect(ids(await get('E001', `/cash-outs?${range}&q=lunch`))).toStrictEqual([expense]);
  });

  it('state values: done lists the plain rows, cancelled none of them', async () => {
    expect(ids(await get('E001', `/cash-outs?${range}&state=done`))).toHaveLength(3);
    expect(ids(await get('E001', `/cash-outs?${range}&state=cancelled`))).toStrictEqual([]);
  });

  it('limit 101 is 400 validation; no code and no mine is 403 naming cashout.view', async () => {
    const big = await get('E002', '/cash-outs?limit=101');
    expect(problem(big)).toStrictEqual([400, 'validation']);
    const none = await get('E004', '/cash-outs');
    expect(problem(none)).toStrictEqual([403, 'forbidden']);
    expect(none.body.context).toMatchObject({ required: 'cashout.view' });
  });

  it('mine=true lists what the caller took; a colleague sees nothing and gets 404 by id', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, date: '2026-09-15' });
    await s.prisma.cash_outs.update({
      where: { id },
      data: { taken_by_user_id: users.E004, taken_by_name: null },
    });
    const mine = await get('E004', '/cash-outs?mine=true&from=2026-09-15&to=2026-09-15');
    expect(ids(mine)).toStrictEqual([id]);
    expect((await get('E004', `/cash-outs/${id}`)).status).toBe(200);
    expect(
      ids(await get('E005', '/cash-outs?mine=true&from=2026-09-15&to=2026-09-15')),
    ).toStrictEqual([]);
    expect(problem(await get('E005', `/cash-outs/${id}`))).toStrictEqual([404, 'not_found']);
  });

  it('outside the scope and unknown ids are 404', async () => {
    expect(problem(await get('E003', `/cash-outs/${expense}`))).toStrictEqual([404, 'not_found']);
    expect(problem(await get('E001', `/cash-outs/${randomUUID()}`))).toStrictEqual([
      404,
      'not_found',
    ]);
    expect(problem(await get('E001', '/cash-outs/not-an-id'))).toStrictEqual([404, 'not_found']);
  });
});

describe('4.8 / 4.9 · "to be returned" and the returns list', () => {
  let a: string;
  let b: string;
  beforeAll(async () => {
    const base = { reason: MUST_RETURN, branch: branches.B2 };
    a = await insertCashOut(s.prisma, { ...base, amount: 60_000n, date: '2026-08-05' });
    await s.prisma.cash_outs.update({
      where: { id: a },
      data: { taken_by_user_id: users.E004, taken_by_name: null },
    });
    await insertCashReturn(s.prisma, { cashOutId: a, branch: branches.B2, date: '2026-08-06' });
    b = await insertCashOut(s.prisma, {
      ...base,
      amount: 50_000n,
      date: '2026-08-04',
      takenByName: 'Driver Ko Lin',
    });
    const c = await insertCashOut(s.prisma, { ...base, amount: 30_000n, date: '2026-08-06' });
    await insertCashReturn(s.prisma, { cashOutId: c, branch: branches.B2, amount: 30_000n });
    await s.prisma.cash_outs.update({
      where: { id: c },
      data: { settled_at: new Date('2026-10-05T10:00:00+06:30') },
    });
    await insertCashOut(s.prisma, {
      ...base,
      amount: 10_000n,
      date: '2026-08-07',
      cancelled: true,
    });
  });
  const url = `/cash-outs/to-be-returned?branch_id=${branches.B2}`;

  it('lists the owed ones oldest first with their returns and the total', async () => {
    const res = await get('E001', url);
    expect(ids(res)).toStrictEqual([b, a]);
    expect(res.body.totals).toStrictEqual({ outstanding_amount: 90_000, count: 2 });
    expect(res.body.items[1].returns).toHaveLength(1);
  });

  it('mine=true lists what the caller took, with no code', async () => {
    const res = await get('E004', `${url}&mine=true`);
    expect(ids(res)).toStrictEqual([a]);
    expect(res.body.totals.outstanding_amount).toBe(40_000);
  });

  it('the taker filter, and a manager of another branch gets an empty answer', async () => {
    const taker = await get('E001', `${url}&taken_by_user_id=${users.E004}`);
    expect(ids(taker)).toStrictEqual([a]);
    const other = await get('E003', url);
    expect(other.body).toMatchObject({ items: [], totals: { count: 0, outstanding_amount: 0 } });
  });

  it('a caller with no code and no mine is 403', async () => {
    expect(problem(await get('E004', url))).toStrictEqual([403, 'forbidden']);
  });

  it('the ceiling: exactly 1,000 owed rows are 200, 1,001 are 500', async () => {
    const owed = await s.prisma.cash_outs.count({
      where: { branch_id: branches.B2, accounting_type: 4, cancelled_at: null, settled_at: null },
    });
    const reason = await s.prisma.cash_out_reasons.findFirstOrThrow({
      where: { name_en: MUST_RETURN },
    });
    const row = () => ({
      id: randomUUID(),
      client_request_id: randomUUID(),
      branch_id: branches.B2,
      reason_id: reason.id,
      accounting_type: 4,
      amount: 1_000n,
      taken_by_name: 'Ko Lin',
      occurred_at: new Date('2026-07-01T10:00:00+06:30'),
      business_date: new Date('2026-07-01T00:00:00Z'),
      recorded_by_user_id: users.E001,
    });
    await s.prisma.cash_outs.createMany({
      data: Array.from({ length: 1_000 - owed }, row),
    });
    expect((await get('E001', url)).status).toBe(200);
    await s.prisma.cash_outs.create({ data: row() });
    expect(problem(await get('E001', url))).toStrictEqual([500, 'internal_error']);
  }, 60_000);

  it('the returns list: another drawer, cancelled rows on request', async () => {
    const cashOut = await insertCashOut(s.prisma, { reason: MUST_RETURN, date: '2026-10-06' });
    const into = await insertCashReturn(s.prisma, {
      cashOutId: cashOut,
      branch: branches.B1,
      date: '2026-10-06',
    });
    await insertCashReturn(s.prisma, {
      cashOutId: cashOut,
      branch: branches.B1,
      date: '2026-10-06',
      cancelled: true,
    });
    const day = `from=2026-10-06&to=2026-10-06&cash_out_id=${cashOut}`;
    const zaw = await get('E003', `/cash-returns?${day}`);
    expect(ids(zaw)).toStrictEqual([into]);
    expect(zaw.body.items[0].branch_id).toBe(branches.B1);
    expect(ids(await get('E002', `/cash-returns?${day}`))).toStrictEqual([]);
    expect(ids(await get('E001', `/cash-returns?${day}`))).toHaveLength(1);
    expect(ids(await get('E001', `/cash-returns?${day}&include_cancelled=true`))).toHaveLength(2);
    expect(problem(await get('E004', '/cash-returns'))).toStrictEqual([403, 'forbidden']);
  });
});
