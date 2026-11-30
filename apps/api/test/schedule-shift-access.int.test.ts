import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type RosterHttp,
  ROSTER_NOW,
  dayOf,
  rosterHttp,
  stampOf,
} from './helpers/schedule-roster.js';
import { generateUnit } from './helpers/schedule-shifts.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-roster tasks 3.2 and 3.10 (tests first) — spec "Single-day writes need the code for each
// branch they touch" (P2.SHF.03 / 04 / 05 · P2-RULE-11 · API-PERM-07 · D-ROLE-07 · owners RS6 = A, RX1 = B):
// Ma Hnin (Manager, B3 only) · Ko Zaw (Manager, B1) · Ko Aung (Barber, no code) · U Kyaw Zin (Admin, company
// scope). Clock Monday 05/Oct/2026 11:00 AM; U Kyaw Zin's Monday 12/Oct is B1 09:00–13:00 and B3 14:00–18:00.
const { B1, B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;

let s: SeededApp;
let api: RosterHttp;
const shift = async (employee: string, date: string, hours: string) => {
  const row = (await dayOf(s, employee, date)).find((candidate) => candidate.hours === hours);
  if (row === undefined) throw new Error(`no shift ${employee} ${date} ${hours}`);
  return row;
};

beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  for (const employee of [E.E004, E.E001, E.E006]) await generateUnit(s, employee);
});
afterAll(() => s.close());

describe('add-schedule-roster · scheduling · Single-day writes need the code for each branch they touch', () => {
  it('Scenario: The branch manager — Ma Hnin adds, edits and removes Ko Aung’s B3 shifts: 201 / 200 / 200', async () => {
    const added = await api.create('E002', {
      employee_id: E.E004,
      branch_id: B3,
      shift_date: '2026-10-11',
      start_time: '10:00',
      end_time: '16:00',
    });
    const thursday = await shift(E.E004, '2026-10-08', '09:00-21:00');
    const edited = await api.update('E002', thursday.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(thursday),
    });
    const friday = await shift(E.E004, '2026-10-09', '09:00-21:00');
    const removed = await api.archive('E002', friday.id);
    expect([added.status, edited.status, removed.status]).toStrictEqual([201, 200, 200]);
  });

  it('Scenario: Another branch’s shift of a shared employee — Ko Zaw adds a B3 shift for U Kyaw Zin: 403', async () => {
    const res = await api.create('E003', {
      employee_id: E.E001,
      branch_id: B3,
      shift_date: '2026-10-13',
      start_time: '10:00',
      end_time: '12:00',
    });
    expect([res.status, res.body.code, res.body.context]).toStrictEqual([
      403,
      'forbidden',
      { required: 'schedule.create' },
    ]);
    expect(await dayOf(s, E.E001, '2026-10-13')).toStrictEqual([]);
  });

  it('Scenario: A move needs both branches — Ma Hnin moves U Kyaw Zin’s B3 shift of 12/Oct to B1: 403, nothing written', async () => {
    const before = await dayOf(s, E.E001, '2026-10-12');
    const b3 = await shift(E.E001, '2026-10-12', '14:00-18:00');
    const res = await api.update('E002', b3.id, {
      branch_id: B1,
      expected_updated_at: stampOf(b3),
    });
    expect([res.status, res.body.code]).toStrictEqual([403, 'forbidden']);
    expect(await dayOf(s, E.E001, '2026-10-12')).toStrictEqual(before);
  });

  it('Scenario: A barber — Ko Aung adds, edits and removes with no schedule code: 403 naming the code', async () => {
    const mine = await shift(E.E004, '2026-10-13', '09:00-21:00');
    const added = await api.create('E004', {
      employee_id: E.E004,
      branch_id: B3,
      shift_date: '2026-10-12',
      start_time: '10:00',
      end_time: '16:00',
    });
    const edited = await api.update('E004', mine.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(mine),
    });
    const removed = await api.archive('E004', mine.id);
    expect(
      [added, edited, removed].map((res) => [res.status, res.body.code, res.body.context]),
    ).toStrictEqual([
      [403, 'forbidden', { required: 'schedule.create' }],
      [403, 'forbidden', { required: 'schedule.update' }],
      [403, 'forbidden', { required: 'schedule.delete' }],
    ]);
  });

  it('Scenario: A shift outside the read scope — Ma Hnin edits and removes a B1 shift: 404 not_found', async () => {
    const htet = await shift(E.E006, '2026-10-08', '09:00-21:00');
    const edited = await api.update('E002', htet.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(htet),
    });
    const removed = await api.archive('E002', htet.id);
    expect([edited, removed].map((res) => [res.status, res.body.code])).toStrictEqual([
      [404, 'not_found'],
      [404, 'not_found'],
    ]);
    expect(await dayOf(s, E.E006, '2026-10-08')).toHaveLength(1);
  });
});

describe('add-schedule-roster · scheduling · Single-day writes need the code for each branch they touch — owner RX1', () => {
  const pair = async () => ({
    b1: await shift(E.E001, '2026-10-12', '09:00-13:00'),
    b3: await shift(E.E001, '2026-10-12', '14:00-18:00'),
  });

  it('Scenario: A B3 edit that would convert a B1 pattern shift — Ma Hnin: 403, both shifts keep their times and source 1', async () => {
    const { b1, b3 } = await pair();
    const before = await dayOf(s, E.E001, '2026-10-12');
    const res = await api.update('E002', b3.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(b3),
    });
    expect([res.status, res.body.code, b1.source, b3.source]).toStrictEqual([
      403,
      'forbidden',
      1,
      1,
    ]);
    expect(await dayOf(s, E.E001, '2026-10-12')).toStrictEqual(before);
  });

  it('Scenario: adding a B3 shift for him on 12/Oct and removing his B3 shift of that date answer 403 too', async () => {
    const { b3 } = await pair();
    const before = await dayOf(s, E.E001, '2026-10-12');
    const added = await api.create('E002', {
      employee_id: E.E001,
      branch_id: B3,
      shift_date: '2026-10-12',
      start_time: '19:00',
      end_time: '20:00',
    });
    const removed = await api.archive('E002', b3.id);
    expect([added.status, added.body.code, removed.status, removed.body.code]).toStrictEqual([
      403,
      'forbidden',
      403,
      'forbidden',
    ]);
    expect(await dayOf(s, E.E001, '2026-10-12')).toStrictEqual(before);
  });

  it('Scenario: Company scope makes the same edit — U Kyaw Zin: 200, ends 5:00 PM, both shifts source 2', async () => {
    const { b3 } = await pair();
    const res = await api.update('E001', b3.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(b3),
    });
    expect([res.status, res.body.ends_at]).toStrictEqual([200, '2026-10-12T17:00:00+06:30']);
    expect(
      (await dayOf(s, E.E001, '2026-10-12')).map((row) => [row.hours, row.source]),
    ).toStrictEqual([
      ['09:00-13:00', 2],
      ['14:00-17:00', 2],
    ]);
  });
});
