import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Earnings } from '../src/modules/commission/index.js';
import { buildAssignment } from './builders/commission.js';
import { finished, mmt } from './helpers/estimate-sales.js';
import { expectQueryCount } from './helpers/query-count.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';

// add-commission-estimate tasks 1.16 and 1.17 — "GET /v1/me/earnings returns the caller's own figures while the flag is
// ON, else 403 earnings_hidden" and "The reads are bounded and their statement count does not grow with the data"
// (P5.CMS.02 · API-PERM-04 · P5-RULE-18 · AD-PERM-05 · CG-PERF-02 · CG-DB-09). Monday 05/Oct/2026, 5:00 PM MMT.
const { employees } = FIXTURE_IDS;
const POINT = 'Point ပုံမှန်';
type Caller = { readonly cookie: string };
let t: SeededApp;
let aung: Caller;
let min: Caller;
let hnin: Caller;
let kyawZin: Caller;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T17:00:00+06:30') });
  const plan = (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
  await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
  await buildAssignment(t.prisma, { employee: 'E005', plan, from: '2026-09-01' });
  [aung, min, hnin, kyawZin] = await Promise.all([
    t.signIn('E004'),
    t.signIn('E005'),
    t.signIn('E002'),
    t.signIn('E001'),
  ]);
});
afterAll(async () => {
  await t.close();
});

const flag = (person: keyof typeof employees, value: boolean | null) =>
  t.prisma.employees.update({
    where: { id: employees[person] },
    data: { show_own_earnings: value },
  });
const get = (caller: Caller | undefined, query = '') => {
  const request = t.http.get(`/api/v1/me/earnings${query}`);
  return caller === undefined ? request : request.set('Cookie', caller.cookie);
};

describe('add-commission-estimate · commission-payroll · GET /v1/me/earnings access and input', () => {
  it('Scenario: Flag OFF — 403 earnings_hidden, no figure in the body, no sales or assignment statement', async () => {
    await flag('E004', false);
    let res: Awaited<ReturnType<typeof get>> | undefined;
    const sql = await statementsOf(async () => {
      res = await get(aung);
    });
    expect(res?.status).toBe(403);
    expect(Object.keys(res?.body as object).sort()).toStrictEqual(
      ['code', 'request_id', 'status', 'title', 'type'].sort(),
    );
    expect(res?.body).toMatchObject({ code: 'earnings_hidden', status: 403 });
    expect(JSON.stringify(res?.body)).not.toMatch(/amount|tier|estimate/i);
    expect(
      sql.filter((text) =>
        /\bsales\b|sale_items|employee_commission_plans|payroll_runs/.test(text),
      ),
    ).toStrictEqual([]);
  });

  it('Scenario: The Admin and the manager read no colleague — 403 with the flag OFF, an id in the query is not read', async () => {
    await flag('E001', false);
    await flag('E002', null);
    expect((await get(kyawZin, `?employee_id=${employees.E004}`)).body).toMatchObject({
      code: 'earnings_hidden',
    });
    expect((await get(hnin)).status).toBe(403);
  });

  it('Scenario: An id in the query is not read — Ko Min gets his own figures', async () => {
    await flag('E005', true);
    await flag('E004', true);
    await finished(t, 'E004', 12_345, mmt('2026-10-02'));
    const res = await get(min, `?month=2026-10&employee_id=${employees.E004}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ month_sales_amount: 0 });
  });

  it.each(['2026-13', '2026-9', 'Oct'])(
    'Scenario: month=%s is 400 validation on month',
    async (month) => {
      const res = await get(aung, `?month=${month}`);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation' });
      expect((res.body as { errors: { field: string }[] }).errors[0]?.field).toBe('month');
    },
  );

  it('Scenario: Default month — 2026-10 at 5:00 PM; 2026-10 at 11:59 PM on 31/Oct and 2026-11 at 12:00 AM on 01/Nov', async () => {
    expect((await get(aung)).body).toMatchObject({ month: '2026-10' });
    const lastMinute = new Date('2026-10-31T23:59:00+06:30');
    t.clock?.set(lastMinute);
    expect((await get(await t.signIn('E004', { at: lastMinute }))).body).toMatchObject({
      month: '2026-10',
    });
    const midnight = new Date('2026-11-01T00:00:00+06:30');
    t.clock?.set(midnight);
    expect((await get(await t.signIn('E004', { at: midnight }))).body).toMatchObject({
      month: '2026-11',
    });
    t.clock?.set(new Date('2026-10-05T17:00:00+06:30'));
  });

  it('Scenario: Not signed in is 401 unauthenticated', async () => {
    const res = await get(undefined);
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ code: 'unauthenticated' });
  });

  it('Scenario: Header — 200 with Cache-Control: no-store', async () => {
    const res = await get(aung);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
  });
});

describe('add-commission-estimate · commission-payroll · The reads are bounded', () => {
  it('Scenario: Statements do not grow — the same count with 4 sales and with 140 sales in the month', async () => {
    await flag('E005', true);
    const mine = () =>
      t.app.get(Earnings).mine(t.prisma, employees.E005, { month: '2026-10', day: '2026-10-05' });
    for (let day = 1; day <= 4; day += 1) await finished(t, 'E005', 1_000, mmt(`2026-10-0${day}`));
    // The assignment read is three statements (the row, its plan, its tiers — add-commission-plans), the bases one, the
    // published run one: five, and the same whatever the number of sales.
    const few = await expectQueryCount(mine, 5);
    for (let n = 0; n < 136; n += 1) {
      await finished(
        t,
        'E005',
        1_000,
        mmt('2026-10-04', `10:${String(n % 60).padStart(2, '0')}:00`),
      );
    }
    const many = await expectQueryCount(mine, 5);
    expect(many.count).toBe(few.count);
    const answer = await mine();
    expect(answer.month_sales_amount).toBe(140_000);
  });
});
