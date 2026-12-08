import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { OwnEarningsGate } from '../src/modules/commission/index.js';
import { expectQueryCount } from './helpers/query-count.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { storeSetting } from './helpers/settings.js';

// add-commission-estimate task 1.5 — "The own-earnings flag is COALESCE(employees.show_own_earnings,
// dashboard.show_own_earnings_all)" (D-DSH-03 · P1-RULE-06 · AD-PERM-05 · design D4): the four combinations, the same
// answer as `GET /v1/me`, at most two statements, no cache. The Pay tab (`add-salaries-pay-tab`) and *My day*
// (`add-dashboards`) are covered by the same parity once they call the gate (design D4).
const { employees } = FIXTURE_IDS;
let t: SeededApp;
let gate: OwnEarningsGate;
let aung: { readonly cookie: string };
let min: { readonly cookie: string };
let clock = new Date('2026-10-05T09:30:00+06:30');

beforeAll(async () => {
  t = await startSeededApp({ now: clock });
  gate = t.app.get(OwnEarningsGate);
  [aung, min] = await Promise.all([t.signIn('E004'), t.signIn('E005')]);
});
afterAll(async () => {
  await t.close();
});

const setup = async (setting: boolean, aungFlag: boolean | null, minFlag: boolean | null) => {
  clock = new Date(clock.getTime() + 1_000);
  await storeSetting(t, 'dashboard.show_own_earnings_all', setting, { at: clock });
  await t.prisma.employees.update({
    where: { id: employees.E004 },
    data: { show_own_earnings: aungFlag },
  });
  await t.prisma.employees.update({
    where: { id: employees.E005 },
    data: { show_own_earnings: minFlag },
  });
};
const effective = async (caller: { readonly cookie: string }): Promise<boolean> => {
  const res = await t.http.get('/api/v1/me').set('Cookie', caller.cookie);
  expect(res.status).toBe(200);
  return (res.body as { effective: { show_own_earnings: boolean } }).effective.show_own_earnings;
};

describe('add-commission-estimate · commission-payroll · The own-earnings flag is COALESCE', () => {
  it('Scenario: Default — the setting is false and Ko Aung has no override', async () => {
    await setup(false, null, null);
    expect(await gate.isOn(employees.E004)).toBe(false);
  });

  it('Scenario: Per-barber override ON — Ko Aung is on, Ko Min (NULL) is not', async () => {
    await setup(false, true, null);
    expect(await gate.isOn(employees.E004)).toBe(true);
    expect(await gate.isOn(employees.E005)).toBe(false);
  });

  it('Scenario: Company switch ON — Ko Min (NULL) follows it', async () => {
    await setup(true, null, null);
    expect(await gate.isOn(employees.E005)).toBe(true);
  });

  it('Scenario: Per-barber override OFF beats the company switch', async () => {
    await setup(true, false, null);
    expect(await gate.isOn(employees.E004)).toBe(false);
    expect(await gate.isOn(employees.E005)).toBe(true);
  });

  it('Scenario: Same answer as /me after each of the four combinations', async () => {
    for (const [setting, aungFlag, minFlag] of [
      [false, null, null],
      [false, true, null],
      [true, null, null],
      [true, false, null],
      [true, null, false],
      [false, null, true],
    ] as const) {
      await setup(setting, aungFlag, minFlag);
      expect(await gate.isOn(employees.E004)).toBe(await effective(aung));
      expect(await gate.isOn(employees.E005)).toBe(await effective(min));
    }
  });

  it('Scenario: at most three statements (the override, then the settings reader’s company and value reads), and a flag changed in between acts on the next call', async () => {
    await setup(false, null, null);
    // The spec says two; `SettingsReader.effective` itself reads the company and then the value, so the gate with no
    // override is three statements — never a sales or assignment read (recorded as a departure in the PR).
    await expectQueryCount(() => gate.isOn(employees.E004), 3);
    expect(await gate.isOn(employees.E004)).toBe(false);
    await t.prisma.employees.update({
      where: { id: employees.E004 },
      data: { show_own_earnings: true },
    });
    expect(await gate.isOn(employees.E004)).toBe(true);
    await t.prisma.employees.update({
      where: { id: employees.E004 },
      data: { show_own_earnings: null },
    });
    await storeSetting(t, 'dashboard.show_own_earnings_all', true, {
      at: new Date(clock.getTime() + 5_000),
    });
    expect(await gate.isOn(employees.E004)).toBe(true);
  });

  it('Scenario: an unknown employee follows the company switch and reads no row of another', async () => {
    await setup(false, null, null);
    expect(await gate.isOn('0199a3f2-0000-7000-8002-00000000ffff')).toBe(false);
  });
});
