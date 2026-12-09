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

// add-schedule-roster tasks 3.4 · 3.6 · 3.7 (tests first) — P2.SHF.03 / 04 / 05 (P2-RULE-07 · P2-RULE-08 ·
// D-SCH-02 · API-IDEM-04 · reading 4). Ma Hnin (Manager, B3) and U Kyaw Zin (Admin) write Ko Aung's (B3,
// 09:00–21:00 Mon–Sat), Ko Min's (B3, 10:00–20:00 Mon–Sat) and U Kyaw Zin's (Monday B1 09:00–13:00, B3
// 14:00–18:00) shifts; clock Monday 05/Oct/2026 11:00 AM.
const { B1, B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;

let s: SeededApp;
let api: RosterHttp;
const only = <T>(rows: readonly T[]): T => {
  const [row] = rows;
  if (row === undefined) throw new Error('expected one row');
  return row;
};
const onDate = async (employee: string, date: string) => only(await dayOf(s, employee, date));
const body = (employee: string, branch: string, date: string, start: string, end: string) => ({
  employee_id: employee,
  branch_id: branch,
  shift_date: date,
  start_time: start,
  end_time: end,
});
const auditRows = (action: string) => s.prisma.audit_events.count({ where: { action } });

beforeAll(async () => {
  s = await seededApp(ROSTER_NOW);
  api = rosterHttp(s);
  for (const employee of [E.E004, E.E005, E.E001]) await generateUnit(s, employee);
});
afterAll(() => s.close());

describe('add-schedule-roster · scheduling · A manual shift is added for one day and makes the day manual', () => {
  it('Scenario: A Sunday shift — 201, source 2, Myanmar times, a Location, no warnings', async () => {
    const res = await api.create('E002', body(E.E004, B3, '2026-10-11', '10:00', '16:00'));
    expect([res.status, res.body.source, res.body.starts_at, res.body.ends_at]).toStrictEqual([
      201,
      2,
      '2026-10-11T10:00:00+06:30',
      '2026-10-11T16:00:00+06:30',
    ]);
    expect(res.headers.location).toBe(`/api/v1/schedule/shifts/${res.body.id}`);
    expect(res.body.warnings).toStrictEqual([]);
    expect((await dayOf(s, E.E004, '2026-10-11')).map((row) => [row.id, row.source])).toStrictEqual(
      [[res.body.id, 2]],
    );
  });

  it('Scenario: An extra hour converts the pattern shift — same id and pattern row; a pattern save leaves the two', async () => {
    const before = await onDate(E.E005, '2026-10-07');
    const res = await api.create('E002', body(E.E005, B3, '2026-10-07', '20:00', '21:00'));
    expect(res.status).toBe(201);
    const after = await dayOf(s, E.E005, '2026-10-07');
    expect(after.map((row) => [row.hours, row.source])).toStrictEqual([
      ['10:00-20:00', 2],
      ['20:00-21:00', 2],
    ]);
    expect(after[0]).toMatchObject({ id: before.id, pattern: before.pattern });
  });
});

describe('add-schedule-roster · scheduling · A manual shift is checked like a pattern segment', () => {
  it('Scenario: End before start — 400 validation with end_before_start on end_time, nothing written', async () => {
    const res = await api.create('E002', body(E.E004, B3, '2026-10-14', '16:00', '15:00'));
    expect([res.status, res.body.code, res.body.errors]).toStrictEqual([
      400,
      'validation',
      [{ field: 'end_time', code: 'end_before_start' }],
    ]);
    expect(await onDate(E.E004, '2026-10-14')).toMatchObject({ source: 1 });
  });

  it('Scenario: Not assigned — Ko Aung at B1 on 07/Oct and Ko Naing at B3 on 06/Oct: 422 not_assigned_to_branch', async () => {
    const aung = await api.create('E001', body(E.E004, B1, '2026-10-07', '10:00', '12:00'));
    const naing = await api.create('E001', body(E.E009, B3, '2026-10-06', '10:00', '12:00'));
    expect([aung, naing].map((res) => [res.status, res.body.code])).toStrictEqual([
      [422, 'not_assigned_to_branch'],
      [422, 'not_assigned_to_branch'],
    ]);
    expect(await dayOf(s, E.E009, '2026-10-06')).toStrictEqual([]);
  });

  it('Scenario: Too little gap — U Kyaw Zin’s own B1 18:30–20:00 on 12/Oct: 422 cross_branch_gap 60 / 30, then 19:00 → 201', async () => {
    const afternoon = (await dayOf(s, E.E001, '2026-10-12')).find(
      (row) => row.hours === '14:00-18:00',
    );
    const refused = await api.create('E001', body(E.E001, B1, '2026-10-12', '18:30', '20:00'));
    expect([refused.status, refused.body.code, refused.body.context]).toStrictEqual([
      422,
      'cross_branch_gap',
      { needed: 60, actual: 30, after_segment: afternoon?.id },
    ]);
    expect((await dayOf(s, E.E001, '2026-10-12')).every((row) => row.source === 1)).toBe(true);
    const exact = await api.create('E001', body(E.E001, B1, '2026-10-12', '19:00', '21:00'));
    expect(exact.status).toBe(201);
  });

  it('Scenario: Overlap — Ma Hnin adds Ko Min’s B3 19:00–21:00 where 10:00–20:00 exists: 409 shift_overlap, the shift keeps source 1', async () => {
    const res = await api.create('E002', body(E.E005, B3, '2026-10-08', '19:00', '21:00'));
    expect([res.status, res.body.code]).toStrictEqual([409, 'shift_overlap']);
    expect(
      (await dayOf(s, E.E005, '2026-10-08')).map((row) => [row.hours, row.source]),
    ).toStrictEqual([['10:00-20:00', 1]]);
  });
});

describe('add-schedule-roster · scheduling · A shift’s branch or times are edited, and the day becomes manual', () => {
  it('Scenario: Shorter Thursday — 200, ends 5:00 PM, source 2, the same pattern row', async () => {
    const before = await onDate(E.E004, '2026-10-08');
    const res = await api.update('E002', before.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(before),
    });
    expect([res.status, res.body.ends_at, res.body.source]).toStrictEqual([
      200,
      '2026-10-08T17:00:00+06:30',
      2,
    ]);
    expect(res.body.schedule_pattern_id).toBe(before.pattern);
    expect(await onDate(E.E004, '2026-10-08')).toMatchObject({ hours: '09:00-17:00', source: 2 });
  });

  it('Scenario: The roster grid echo — the updated_at read from the roster, with milliseconds, is accepted by the PATCH (workbook NG, Schedule Roster case 30)', async () => {
    const before = await onDate(E.E004, '2026-10-10');
    // A stored `updated_at` whose milliseconds are not zero, as any row written by the app has.
    await s.prisma
      .$executeRaw`UPDATE schedule_shifts SET updated_at = '2026-10-05T04:30:00.456Z' WHERE id = ${before.id}::uuid`;
    const { cookie } = await s.signIn('E002');
    const read = await s.http
      .get('/api/v1/schedule/shifts?branch_id=' + B3 + '&from=2026-10-10&to=2026-10-10')
      .set('Cookie', cookie);
    expect(read.status).toBe(200);
    const shown = (read.body.items as { id: string; updated_at: string }[]).find(
      (shift) => shift.id === before.id,
    );
    expect(shown?.updated_at).toBe('2026-10-05T11:00:00.456+06:30');
    const res = await api.update('E002', before.id, {
      end_time: '17:00',
      expected_updated_at: shown?.updated_at,
    });
    expect([res.status, res.body.ends_at]).toStrictEqual([200, '2026-10-10T17:00:00+06:30']);
  });

  it('Scenario: Stale screen — U Kyaw Zin saved first, Ma Hnin’s old updated_at: 409 conflict, his change stays', async () => {
    const loaded = await onDate(E.E005, '2026-10-09');
    // The clock is fixed: move it, so U Kyaw Zin's save gets a later `updated_at` than the one Ma Hnin holds.
    s.clock?.set(new Date(ROSTER_NOW.getTime() + 60_000));
    const first = await api.update('E001', loaded.id, {
      end_time: '19:00',
      expected_updated_at: stampOf(loaded),
    });
    const second = await api.update('E002', loaded.id, {
      end_time: '18:00',
      expected_updated_at: stampOf(loaded),
    });
    expect([first.status, second.status, second.body.code]).toStrictEqual([200, 409, 'conflict']);
    expect(await onDate(E.E005, '2026-10-09')).toMatchObject({ hours: '10:00-19:00' });
  });

  it('Scenario: Moved to a branch without assignment — U Kyaw Zin moves Ko Aung’s shift to B1: 422', async () => {
    const tuesday = await onDate(E.E004, '2026-10-13');
    const res = await api.update('E001', tuesday.id, {
      branch_id: B1,
      expected_updated_at: stampOf(tuesday),
    });
    expect([res.status, res.body.code]).toStrictEqual([422, 'not_assigned_to_branch']);
    expect(await onDate(E.E004, '2026-10-13')).toStrictEqual(tuesday);
  });

  it('a send that sets what is there changes nothing: 200, no audit row', async () => {
    const thursday = await onDate(E.E004, '2026-10-08');
    const audits = await auditRows('shift.update');
    const res = await api.update('E002', thursday.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(thursday),
    });
    expect([res.status, await auditRows('shift.update')]).toStrictEqual([200, audits]);
  });
});

describe('add-schedule-roster · scheduling · Removing a shift leaves an archived manual marker', () => {
  it('Scenario: A day off on Friday — archived, source 2; the nightly run inserts nothing; an edit of it is 409', async () => {
    const friday = await onDate(E.E004, '2026-10-09');
    const res = await api.archive('E002', friday.id, { note: 'Family event' });
    expect([res.status, res.body.source, typeof res.body.archived_at]).toStrictEqual([
      200,
      2,
      'string',
    ]);
    await generateUnit(s, E.E004);
    expect(await dayOf(s, E.E004, '2026-10-09')).toMatchObject([{ archived: true, source: 2 }]);
    const stale = await api.update('E002', friday.id, {
      end_time: '17:00',
      expected_updated_at: stampOf(friday),
    });
    expect([stale.status, stale.body.code]).toStrictEqual([409, 'conflict']);
  });

  it('Scenario: Removed twice — 200, archived_at unchanged, no second audit row', async () => {
    const marker = await onDate(E.E004, '2026-10-09');
    const audits = await auditRows('shift.archive');
    const res = await api.archive('E002', marker.id, { note: 'Family event' });
    expect(res.status).toBe(200);
    expect(await dayOf(s, E.E004, '2026-10-09')).toStrictEqual([marker]);
    expect(await auditRows('shift.archive')).toBe(audits);
  });
});

describe('add-schedule-roster · scheduling · A manual day is left alone by a later pattern save', () => {
  it('Scenario: Ko Min’s pattern saved with new hours — 07/Oct keeps exactly the two shifts of the extra hour', async () => {
    const save = await s.http
      .put(`/api/v1/employees/${E.E005}/schedule-pattern`)
      .set('Cookie', (await s.signIn('E002')).cookie)
      .send({
        effective_from: '2026-10-06',
        days: [1, 2, 3, 4, 5, 6].map((day_of_week) => ({
          day_of_week,
          segments: [{ branch_id: B3, start_time: '11:00', end_time: '19:00' }],
        })),
      });
    expect(save.status).toBe(200);
    const active = (await dayOf(s, E.E005, '2026-10-07')).filter((row) => !row.archived);
    expect(active.map((row) => [row.hours, row.source])).toStrictEqual([
      ['10:00-20:00', 2],
      ['20:00-21:00', 2],
    ]);
  });
});
