import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  ROSTER_NOW,
  type RosterHttp,
  dayOf,
  rosterHttp,
  stampOf,
} from './helpers/schedule-roster.js';
import { activeShifts, generateUnit } from './helpers/schedule-shifts.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-schedule-roster task 3.9 — design D7 · part 1 D6: a P2.SHF.04 and the generation unit of the same
// employee run at once; both take `schedule:<employee_id>`, so they take turns and the manual day survives.
const E = FIXTURE_IDS.employees;

let s: SeededApp;
let api: RosterHttp;
beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  await generateUnit(s, E.E004);
});
afterAll(() => s.close());

describe('add-schedule-roster · scheduling · An edit and the nightly generation of one employee run together', () => {
  it('Scenario: Ko Aung’s 08/Oct edit and a generation unit in parallel — the manual day survives, no 23P01', async () => {
    const [thursday] = await dayOf(s, E.E004, '2026-10-08');
    if (thursday === undefined) throw new Error('no shift on 08/Oct');
    const [edit, generation] = await Promise.all([
      api.update('E002', thursday.id, {
        end_time: '17:00',
        expected_updated_at: stampOf(thursday),
      }),
      generateUnit(s, E.E004),
    ]);
    expect(edit.status).toBe(200);
    expect(generation).toBeDefined();
    expect(
      (await activeShifts(s, E.E004))
        .filter((row) => row.date === '2026-10-08')
        .map((row) => [row.hours, row.source]),
    ).toStrictEqual([['09:00-17:00', 2]]);
  });
});
