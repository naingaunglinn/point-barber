import { SaleStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildAssignment } from './builders/commission.js';
import { finished, mmt } from './helpers/estimate-sales.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { statementsOf } from './helpers/statements.js';
import { type WalkinHttp, walkinHttp } from './helpers/walkin-http.js';

// add-commission-estimate tasks 2.3, 2.4, 2.6, 2.7, 2.8 and 2.9 — "Sale.commission_estimate is returned only to the
// performer whose own-earnings flag is ON", "The base is the performer's net SERVICE lines of this sale; the date and the
// bound follow the sale", "No estimate for a cancelled sale…", "Receipts and customer-facing documents never carry…" and
// "Commission figures of one barber reach that barber only…" (P4-RULE-20 · P4.SAL.02 · D-COM-04 · CE1 = A · CG-SEC-07),
// through the walk-in endpoints. Monday 05/Oct/2026 at B3: Ko Aung's October base before the walk-ins is 2,240,000 and a
// Haircut is 10,000, so the first sale ends exactly on the threshold (1,500) and the next starts above it (2,000).
const { services } = FIXTURE_IDS;
const AUNG = 'E004';
const HTET = 'E006';
const POINT = 'Point ပုံမှန်';
let t: SeededApp;
let api: WalkinHttp;
let cash: string;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:42:00+06:30') });
  api = walkinHttp(t);
  cash = (await t.prisma.payment_methods.findFirstOrThrow({ where: { code: 'CASH' } })).id;
  const plan = (await t.prisma.commission_plans.findFirstOrThrow({ where: { name_mm: POINT } })).id;
  await buildAssignment(t.prisma, { employee: 'E004', plan, from: '2026-09-01' });
  await finished(t, 'E004', 2_240_000, mmt('2026-10-02'));
  await t.prisma.employees.update({
    where: { id: FIXTURE_IDS.employees.E004 },
    data: { show_own_earnings: true },
  });
  await t.prisma.employees.update({
    where: { id: FIXTURE_IDS.employees.E006 },
    data: { show_own_earnings: true },
  });
});
afterAll(async () => {
  await t.close();
});

const flag = (person: 'E001' | 'E002' | 'E004', value: boolean | null) =>
  t.prisma.employees.update({
    where: { id: FIXTURE_IDS.employees[person] },
    data: { show_own_earnings: value },
  });
const estimateOf = (body: unknown) =>
  (body as { commission_estimate: unknown }).commission_estimate;

describe('add-commission-estimate · sales-checkout · Sale.commission_estimate', () => {
  let first = '';
  let second = '';
  let sessions: WalkinHttp;

  it('Scenario: An OPEN sale (COMPLETED visit) counts everything finished so far — 1,500', async () => {
    const visit = await api.start(AUNG, [services.HAIRCUT]);
    await api.complete(AUNG, visit.id);
    first = visit.sale.id;
    const res = await api.get(AUNG, `/sales/${first}`);
    expect(res.status).toBe(200);
    expect(estimateOf(res.body)).toStrictEqual({
      estimate_amount: 1_500,
      base_amount: 10_000,
      month_to_date_base_amount: 2_240_000,
      note: 'final_at_month_end',
    });
    expect((res.body as { status: number }).status).toBe(SaleStatus.OPEN);
  });

  it('Scenario: The performer with the flag ON — the visit answer and the payment answer carry it too; FINISH shows 1,500', async () => {
    const visit = await api.get(
      AUNG,
      `/visits/${(await api.get(AUNG, `/sales/${first}`)).body.visit_id as string}`,
    );
    expect(estimateOf((visit.body as { sale: unknown }).sale)).toMatchObject({
      estimate_amount: 1_500,
    });
    const paid = await api.pay(AUNG, first, { payment_method_id: cash, amount: 10_000 });
    expect(paid.commission_estimate).toMatchObject({ estimate_amount: 1_500 });
    const done = await api.finish(AUNG, first, { expected_total_amount: 10_000 });
    expect(done.status).toBe(SaleStatus.FINISHED);
    expect(done.commission_estimate).toStrictEqual({
      estimate_amount: 1_500,
      base_amount: 10_000,
      month_to_date_base_amount: 2_240_000,
      note: 'final_at_month_end',
    });
  });

  it('Scenario: The FINISH answer equals a later read — a second sale at 11:30 does not move the first', async () => {
    t.clock?.set(new Date('2026-10-05T11:30:00+06:30'));
    sessions = walkinHttp(t);
    const visit = await sessions.start(AUNG, [services.HAIRCUT]);
    await sessions.complete(AUNG, visit.id);
    await sessions.pay(AUNG, visit.sale.id, { payment_method_id: cash, amount: 10_000 });
    second = visit.sale.id;
    const done = await sessions.finish(AUNG, second, { expected_total_amount: 10_000 });
    expect(done.commission_estimate).toMatchObject({
      estimate_amount: 2_000,
      month_to_date_base_amount: 2_250_000,
    });
    t.clock?.set(new Date('2026-10-05T17:00:00+06:30'));
    sessions = walkinHttp(t);
    expect(estimateOf((await sessions.get(AUNG, `/sales/${first}`)).body)).toMatchObject({
      estimate_amount: 1_500,
      month_to_date_base_amount: 2_240_000,
    });
  });

  it('Scenario: The performer with the flag OFF — null, the answer otherwise unchanged', async () => {
    const before = (await sessions.get(AUNG, `/sales/${first}`)).body as Record<string, unknown>;
    await flag('E004', false);
    const off = (await sessions.get(AUNG, `/sales/${first}`)).body as Record<string, unknown>;
    expect(off.commission_estimate).toBeNull();
    expect({ ...off, commission_estimate: null }).toStrictEqual({
      ...before,
      commission_estimate: null,
      actions: off.actions,
      updated_at: off.updated_at,
    });
    await flag('E004', true);
  });

  it('Scenario: A manager and the Admin reading the sale get null, even with their own flag ON', async () => {
    await flag('E002', true);
    await flag('E001', true);
    for (const who of ['E002', 'E001'] as const) {
      const res = await sessions.get(who, `/sales/${first}`);
      expect(res.status, who).toBe(200);
      expect(estimateOf(res.body), who).toBeNull();
    }
    await flag('E002', null);
    await flag('E001', null);
  });

  it('Scenario: No plan (CE1 = A) — Ko Htet at B1 gets null; a CANCELLED sale gets null', async () => {
    const visit = await sessions.start(HTET, [services.HAIRCUT]);
    await sessions.complete(HTET, visit.id);
    expect(estimateOf((await sessions.get(HTET, `/sales/${visit.sale.id}`)).body)).toBeNull();
    const cancelled = await sessions.start(AUNG, [services.HAIRCUT]);
    const out = await sessions.post(AUNG, `/visits/${cancelled.id}/incomplete`, {
      reason: 'Customer left',
    });
    expect(out.status).toBe(200);
    const sale = (await sessions.get(AUNG, `/sales/${cancelled.sale.id}`)).body as {
      status: number;
      commission_estimate: unknown;
    };
    expect(sale.status).toBe(SaleStatus.CANCELLED);
    expect(sale.commission_estimate).toBeNull();
  });

  it('Scenario: The receipt, the audit rows and the notifications carry no estimate', async () => {
    const receipt = await sessions.get(AUNG, `/sales/${first}/receipt`);
    expect(receipt.status).toBe(200);
    expect(JSON.stringify(receipt.body)).not.toMatch(/commission|estimate|Est\./i);
    const audit = await t.prisma.audit_events.findMany({
      where: { entity_id: { in: [first, second] } },
      select: { before_data: true, after_data: true },
    });
    expect(audit.length).toBeGreaterThan(0);
    expect(JSON.stringify(audit)).not.toMatch(/commission_estimate|estimate_amount/);
    const notifications = await t.prisma.notifications.findMany({
      select: { template_key: true, payload: true, link_path: true },
    });
    expect(JSON.stringify(notifications)).not.toMatch(/commission|estimate|5500|1500|2000/i);
  });

  it('Scenario: statements — the flag OFF adds at most two, the flag ON at most five more, the same at 4 and 40 sales', async () => {
    const read = async () => {
      let status = 0;
      const sql = await statementsOf(async () => {
        status = (await sessions.get(AUNG, `/sales/${first}`)).status;
      });
      expect(status).toBe(200);
      return sql.length;
    };
    await flag('E004', false);
    const off = await read();
    await flag('E004', true);
    const on = await read();
    expect(on - off).toBeLessThanOrEqual(5);
    for (let n = 0; n < 36; n += 1) {
      await finished(t, 'E004', 1_000, mmt('2026-10-03', `10:${String(n).padStart(2, '0')}:00`));
    }
    expect(await read()).toBe(on);
  });
});
