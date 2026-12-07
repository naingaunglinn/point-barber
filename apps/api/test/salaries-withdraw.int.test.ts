import { businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { buildFinalizedRun } from './builders/commission.js';
import { buildSalary } from './builders/salaries.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-salaries-pay-tab tasks 2.10, 2.11, 2.14 (history) and 2.17 (withdraw side) — spec "Withdrawing a wrong
// salary row archives it and re-links the previous row", "The salary history lists the non-archived rows…"
// and "Nobody changes their own pay" for the withdraw (P5.EPY.02 · P5.EPY.04 · OPEN-40 (b) · recorded
// reading 20 · D-DAT-05). Monday 05/Oct/2026, 10:00 AM MMT; Ko Min = E005, Ko Aung = E004.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
const { employees, users } = FIXTURE_IDS;
const API = '/api/v1/employees';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
});
afterAll(async () => {
  await t.close();
});
afterEach(async () => {
  // hard-delete: CG-TEST-09 — test rows only; audit_events is append-only and is not touched
  await t.prisma.employee_salaries.deleteMany({});
  // hard-delete: CG-TEST-09 — test rows only
  await t.prisma.payroll_runs.deleteMany({});
});

const withdraw = (employee: string, id: string, body: object = { reason: 'Entered by mistake' }) =>
  t.http
    .post(`${API}/${employee}/salaries/${id}/withdraw`)
    .set('Cookie', kyawZin.cookie)
    .send(body);
const history = (employee: string) =>
  t.http.get(`${API}/${employee}/salaries`).set('Cookie', kyawZin.cookie);
const row = (id: string) => t.prisma.employee_salaries.findUniqueOrThrow({ where: { id } });
const endOf = async (id: string) => {
  const { effective_to: end } = await row(id);
  return end === null ? null : businessDateOf(end);
};

describe('add-salaries-pay-tab · Withdrawing a wrong salary row', () => {
  it('Scenario: Withdraw the open raise — archived not deleted, the answer is the one open row, one audit row', async () => {
    const a = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-14',
    });
    const b = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 350_000,
      from: '2026-10-15',
    });
    const res = await withdraw(employees.E005, b);
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      id: a,
      basic_salary_amount: 300_000,
      effective_to: null,
    });
    expect(await row(b)).toMatchObject({
      archived_by_user_id: users.E001,
      archive_reason: 'Entered by mistake',
      archived_at: new Date('2026-10-05T10:00:00+06:30'),
    });
    const audits = await t.prisma.audit_events.findMany({
      where: { entity_id: b, action: 'payroll.salary_withdraw' },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ reason: 'Entered by mistake', branch_id: null });
    expect(audits[0]?.before_data).toMatchObject({ basic_salary_amount: 350_000 });
    expect(audits[0]?.after_data).toMatchObject({ previous: { id: a, effective_to: null } });
  });

  it('Scenario: A row between two others — the first row now ends the day before the third', async () => {
    const a = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-14',
    });
    const b = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 350_000,
      from: '2026-10-15',
      to: '2026-10-31',
    });
    const c = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 400_000,
      from: '2026-11-01',
    });
    expect((await withdraw(employees.E005, b)).status).toBe(200);
    expect(await endOf(a)).toBe('2026-10-31');
    expect(await endOf(c)).toBeNull();
  });

  it('Scenario: A previous row with its own end is left alone', async () => {
    const a = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-31',
    });
    const b = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 400_000,
      from: '2027-01-01',
    });
    const res = await withdraw(employees.E005, b);
    expect(res.status).toBe(200);
    expect(await endOf(a)).toBe('2026-10-31');
    expect(res.body.items).toHaveLength(1);
    expect((await row(b)).archived_at).not.toBeNull();
  });

  it('Scenario: The reverse order is refused by the database — the previous row cannot be re-linked before the archive', async () => {
    const a = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-14',
    });
    await buildSalary(t.prisma, { employee: 'E005', amount: 350_000, from: '2026-10-15' });
    await expect(
      t.prisma.employee_salaries.update({ where: { id: a }, data: { effective_to: null } }),
    ).rejects.toThrow();
  });

  it('Scenario: A locked row is 423 and is not archived', async () => {
    const a = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
    });
    await buildFinalizedRun(t.prisma);
    const res = await withdraw(employees.E005, a);
    expect([res.status, res.body.code]).toStrictEqual([423, 'payroll_finalized']);
    expect((await row(a)).archived_at).toBeNull();
  });

  it.each([{ reason: '   ' }, {}])(
    'Scenario: A blank or missing reason %j is 400 reason_required',
    async (body) => {
      const a = await buildSalary(t.prisma, {
        employee: 'E005',
        amount: 300_000,
        from: '2026-10-15',
      });
      const res = await withdraw(employees.E005, a, body);
      expect([res.status, res.body.code]).toStrictEqual([400, 'reason_required']);
      expect((await row(a)).archived_at).toBeNull();
    },
  );

  it("Scenario: Another employee's row is 404; a repeat is 200 with one audit row and the first reason", async () => {
    const aung = await buildSalary(t.prisma, {
      employee: 'E004',
      amount: 250_000,
      from: '2026-09-01',
    });
    const b = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 350_000,
      from: '2026-10-15',
    });
    const other = await withdraw(employees.E005, aung);
    expect([other.status, other.body.code]).toStrictEqual([404, 'not_found']);
    expect((await withdraw(employees.E005, b)).status).toBe(200);
    const repeat = await withdraw(employees.E005, b, { reason: 'A second reason' });
    expect(repeat.status).toBe(200);
    expect(repeat.body.items).toHaveLength(0);
    expect((await row(b)).archive_reason).toBe('Entered by mistake');
    const audits = await t.prisma.audit_events.findMany({
      where: { entity_id: b, action: 'payroll.salary_withdraw' },
    });
    expect(audits).toHaveLength(1);
  });

  it('Scenario: A new row on the archived date is 201', async () => {
    const b = await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 350_000,
      from: '2026-10-15',
    });
    await withdraw(employees.E005, b);
    const res = await t.http
      .post(`${API}/${employees.E005}/salaries`)
      .set('Cookie', kyawZin.cookie)
      .send({ basic_salary_amount: 360_000, effective_from: '2026-10-15' });
    expect(res.status).toBe(201);
  });

  it('Scenario: The Admin withdraws his own row — 422 self_action and the row stays', async () => {
    const own = await buildSalary(t.prisma, {
      employee: 'E001',
      amount: 500_000,
      from: '2026-10-16',
    });
    const res = await withdraw(employees.E001, own);
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
    expect((await row(own)).archived_at).toBeNull();
  });
});

describe('add-salaries-pay-tab · The salary history', () => {
  it("Scenario: Ko Min's two rows — newest first, current and locked flags", async () => {
    await buildSalary(t.prisma, {
      employee: 'E005',
      amount: 300_000,
      from: '2026-09-01',
      to: '2026-10-14',
    });
    await buildSalary(t.prisma, { employee: 'E005', amount: 350_000, from: '2026-10-15' });
    await buildFinalizedRun(t.prisma);
    const res = await history(employees.E005);
    expect(res.status).toBe(200);
    expect(
      res.body.items.map((item: { effective_from: string }) => item.effective_from),
    ).toStrictEqual(['2026-10-15', '2026-09-01']);
    expect(res.body.items[0]).toMatchObject({ current: false, locked: false });
    expect(res.body.items[1]).toMatchObject({
      current: true,
      locked: true,
      set_by: { user_id: users.E001 },
    });
    expect(res.body.items[1].created_at).toMatch(/\+06:30$/);
  });

  it('Scenario: An archived row is left out; nothing finalized means locked false', async () => {
    await buildSalary(t.prisma, { employee: 'E004', amount: 250_000, from: '2026-09-01' });
    await buildSalary(t.prisma, {
      employee: 'E004',
      amount: 380_000,
      from: '2026-10-20',
      archive: { reason: 'x' },
    });
    const res = await history(employees.E004);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ locked: false, current: true });
  });

  it('Scenario: An unknown employee is 404 not_found', async () => {
    const res = await history('0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70');
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});
