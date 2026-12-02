import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ROSTER_NOW,
  type RosterHttp,
  dayOf,
  rosterHttp,
  stampOf,
} from './helpers/schedule-roster.js';
import { generateUnit } from './helpers/schedule-shifts.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-roster task 4.1 (tests first) — P2.SHF.08, a manual day returns to the pattern (P2-RULE-07 ·
// design D4 · owners RS2 · C11). Ko Aung works B3 09:00–21:00 Mon–Sat; Ma Hnin (Manager, B3) resets his
// days; clock Monday 05/Oct/2026 11:00 AM.
const { B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;

let s: SeededApp;
let api: RosterHttp;
const only = <T>(rows: readonly T[]): T => {
  const [row] = rows;
  if (row === undefined) throw new Error('expected one row');
  return row;
};
const on = async (employee: string, date: string) => only(await dayOf(s, employee, date));
const resets = () => s.prisma.audit_events.count({ where: { action: 'schedule.day_reset' } });

beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  for (const employee of [E.E004, E.E001, E.E002]) await generateUnit(s, employee);
});
afterAll(() => s.close());

describe('add-schedule-roster · scheduling · A manual day returns to the pattern', () => {
  it('Scenario: Back to the pattern after an edit — one new 09:00–21:00 PATTERN shift, the old row archived with source 1', async () => {
    const thursday = await on(E.E004, '2026-10-08');
    await api.update('E002', thursday.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(thursday),
    });
    const res = await api.reset('E002', { employee_id: E.E004, date: '2026-10-08' });
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({
      starts_at: '2026-10-08T09:00:00+06:30',
      ends_at: '2026-10-08T21:00:00+06:30',
      source: 1,
    });
    expect(res.body.items[0].id).not.toBe(thursday.id);
    expect(
      (await dayOf(s, E.E004, '2026-10-08')).map((row) => [row.hours, row.source, row.archived]),
    ).toStrictEqual([
      ['09:00-21:00', 1, false],
      ['09:00-17:00', 1, true],
    ]);
    expect(await resets()).toBe(1);
  });

  it('Scenario: Back to the pattern after a removal — the marker gets source 1 and one new shift appears', async () => {
    const friday = await on(E.E004, '2026-10-09');
    await api.archive('E002', friday.id);
    const res = await api.reset('E002', { employee_id: E.E004, date: '2026-10-09' });
    expect([res.status, res.body.items.length]).toStrictEqual([200, 1]);
    expect(res.body.items[0]).toMatchObject({ starts_at: '2026-10-09T09:00:00+06:30', source: 1 });
    expect(
      (await dayOf(s, E.E004, '2026-10-09')).map((row) => [
        row.id === friday.id,
        row.source,
        row.archived,
      ]),
    ).toStrictEqual([
      [false, 1, false],
      [true, 1, true],
    ]);
  });

  it('Scenario: A day that was not manual — 200, the same shift (same id), no audit row', async () => {
    const before = await on(E.E004, '2026-10-06');
    const audits = await resets();
    const res = await api.reset('E002', { employee_id: E.E004, date: '2026-10-06' });
    expect([res.status, res.body.items.map((item: { id: string }) => item.id)]).toStrictEqual([
      200,
      [before.id],
    ]);
    expect(await resets()).toBe(audits);
  });
});

describe('add-schedule-roster · scheduling · A reset stays inside its window, its scope and its own-shift rule', () => {
  it('Scenario: Resetting yesterday — 422 outside_window with from = today', async () => {
    const res = await api.reset('E002', { employee_id: E.E004, date: '2026-10-04' });
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      422,
      'outside_window',
      { from: '2026-10-05', to: '2026-10-26' },
    ]);
  });

  it('Scenario: Reset over two branches — Ma Hnin resets U Kyaw Zin’s 12/Oct (B1 and B3 segments): 403', async () => {
    const before = await dayOf(s, E.E001, '2026-10-12');
    const res = await api.reset('E002', { employee_id: E.E001, date: '2026-10-12' });
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await dayOf(s, E.E001, '2026-10-12')).toStrictEqual(before);
  });

  it('Scenario: Her own reset today — Ma Hnin resets her own 05/Oct: 422 self_action', async () => {
    const res = await api.reset('E002', { employee_id: E.E002, date: '2026-10-05' });
    expect([res.status, res.body.code]).toStrictEqual([422, 'self_action']);
  });

  it('Scenario: Her own reset tomorrow is allowed, and U Kyaw Zin resets Ma Hnin’s today', async () => {
    expect((await api.reset('E002', { employee_id: E.E002, date: '2026-10-06' })).status).toBe(200);
    expect((await api.reset('E001', { employee_id: E.E002, date: '2026-10-05' })).status).toBe(200);
  });

  it('a reset of an unknown employee is 404 not_found', async () => {
    const res = await api.reset('E002', {
      employee_id: '0199a3f2-0000-7000-8003-0000deadbeef',
      date: '2026-10-08',
    });
    expect([res.status, res.body.code]).toStrictEqual([404, 'not_found']);
  });
});
