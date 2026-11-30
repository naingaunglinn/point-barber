import { describe, expect, it } from 'vitest';

import { type EligibilityRowState, planEligibility } from './eligibility-planner.js';

// add-service-eligibility task 3.1 — the per-key write table of design D3 (P2-RULE-04 · P2-RULE-06 · owner
// EL1) on the dates of the spec scenarios: Monday 05/Oct/2026, Ko Aung's fixture row from 01/Sep/2026,
// Ma Thida's rows created that day. `D` = 2026-10-05 unless a case says otherwise.
const D = '2026-10-05';

const row = (
  id: string,
  effective_from: string,
  effective_to: string | null = null,
  home_allowed = false,
): EligibilityRowState => ({ id, effective_from, effective_to, home_allowed });

const tick = (home_allowed?: boolean) => ({
  eligible: true,
  ...(home_allowed === undefined ? {} : { home_allowed }),
});
const untick = { eligible: false } as const;

describe('planEligibility — a tick (eligible: true)', () => {
  it('opens a row from D when the pair has none, home false when not sent', () => {
    expect(planEligibility([], tick(), D)).toStrictEqual({
      writes: [{ kind: 'insert', effective_from: D, effective_to: null, home_allowed: false }],
      before: { eligible: false, home_allowed: false },
      after: { eligible: true, home_allowed: false },
    });
  });

  it('takes home_allowed true on a new row when it is sent', () => {
    expect(planEligibility([], tick(true), D).writes).toStrictEqual([
      { kind: 'insert', effective_from: D, effective_to: null, home_allowed: true },
    ]);
  });

  it('is a no-op when the row effective on D already has the same home_allowed', () => {
    const plan = planEligibility([row('a', '2026-09-01')], tick(), D);
    expect(plan.writes).toStrictEqual([]);
    expect(plan.before).toStrictEqual({ eligible: true, home_allowed: false });
    expect(plan.after).toStrictEqual({ eligible: true, home_allowed: false });
  });

  it('keeps the current home_allowed when it is not sent (Scenario: Home not sent)', () => {
    expect(planEligibility([row('a', '2026-09-01', null, true)], tick(), D).writes).toStrictEqual(
      [],
    );
  });

  it('is a no-op when home_allowed is sent and equals the current one', () => {
    expect(
      planEligibility([row('a', '2026-09-01', null, true)], tick(true), D).writes,
    ).toStrictEqual([]);
  });

  it('closes the row on D − 1 and opens a new one when home changes (Scenario: Home allowed from today)', () => {
    const plan = planEligibility([row('a', '2026-09-01')], tick(true), D);
    expect(plan.writes).toStrictEqual([
      { kind: 'update', id: 'a', effective_to: '2026-10-04' },
      { kind: 'insert', effective_from: D, effective_to: null, home_allowed: true },
    ]);
    expect(plan.before).toStrictEqual({ eligible: true, home_allowed: false });
    expect(plan.after).toStrictEqual({ eligible: true, home_allowed: true });
  });

  it('updates in place the row that starts on D (Scenario: A second change on the same day)', () => {
    expect(planEligibility([row('t', D)], tick(true), D).writes).toStrictEqual([
      { kind: 'update', id: 't', home_allowed: true, effective_to: null },
    ]);
  });

  it('bounds the new row by the next later row (Scenario: A scheduled row bounds the new one)', () => {
    const rows = [row('a', '2026-09-01', '2026-10-19'), row('b', '2026-10-20', null, true)];
    expect(planEligibility(rows, tick(true), '2026-10-12').writes).toStrictEqual([
      { kind: 'update', id: 'a', effective_to: '2026-10-11' },
      {
        kind: 'insert',
        effective_from: '2026-10-12',
        effective_to: '2026-10-19',
        home_allowed: true,
      },
    ]);
  });

  it('bounds a first row by a later row when no row is effective on D', () => {
    expect(planEligibility([row('b', '2026-10-12')], tick(), D).writes).toStrictEqual([
      { kind: 'insert', effective_from: D, effective_to: '2026-10-11', home_allowed: false },
    ]);
  });

  it('bounds an in-place update by a later row', () => {
    const rows = [row('t', D), row('b', '2026-10-12', null, true)];
    expect(planEligibility(rows, tick(true), D).writes).toStrictEqual([
      { kind: 'update', id: 't', home_allowed: true, effective_to: '2026-10-11' },
    ]);
  });

  it('opens a new row after an ended row (the earlier row is never re-opened)', () => {
    const plan = planEligibility([row('a', '2026-09-01', '2026-10-04')], tick(), D);
    expect(plan.writes).toStrictEqual([
      { kind: 'insert', effective_from: D, effective_to: null, home_allowed: false },
    ]);
    expect(plan.before).toStrictEqual({ eligible: false, home_allowed: false });
  });

  it('reads the last day of a row as inside it (both ends inclusive)', () => {
    expect(planEligibility([row('a', '2026-09-01', D)], tick(), D).writes).toStrictEqual([]);
  });
});

describe('planEligibility — an un-tick (eligible: false)', () => {
  it('ends the row that started earlier on D − 1 (Scenario: Un-tick from today)', () => {
    const plan = planEligibility([row('a', '2026-09-01')], untick, D);
    expect(plan.writes).toStrictEqual([{ kind: 'update', id: 'a', effective_to: '2026-10-04' }]);
    expect(plan.before).toStrictEqual({ eligible: true, home_allowed: false });
    expect(plan.after).toStrictEqual({ eligible: false, home_allowed: false });
  });

  it('archives the row that starts on D (Scenario: Same-day un-tick)', () => {
    expect(planEligibility([row('t', D)], untick, D).writes).toStrictEqual([
      { kind: 'archive', id: 't' },
    ]);
  });

  it('ends the row on the day before a scheduled un-tick (Scenario: A scheduled un-tick)', () => {
    expect(planEligibility([row('a', '2026-09-01')], untick, '2026-10-20').writes).toStrictEqual([
      { kind: 'update', id: 'a', effective_to: '2026-10-19' },
    ]);
  });

  it('ends the earlier row and archives every later row (Scenario: Later rows are archived)', () => {
    const rows = [row('a', '2026-09-01', '2026-10-19'), row('b', '2026-10-20')];
    expect(planEligibility(rows, untick, '2026-10-12').writes).toStrictEqual([
      { kind: 'update', id: 'a', effective_to: '2026-10-11' },
      { kind: 'archive', id: 'b' },
    ]);
  });

  it('archives two later rows when no row is effective on D', () => {
    const rows = [row('b', '2026-10-12', '2026-10-19'), row('c', '2026-10-20')];
    expect(planEligibility(rows, untick, D).writes).toStrictEqual([
      { kind: 'archive', id: 'b' },
      { kind: 'archive', id: 'c' },
    ]);
  });

  it('archives the row that starts on D and the rows after it', () => {
    const rows = [row('t', D, '2026-10-11'), row('c', '2026-10-12')];
    expect(planEligibility(rows, untick, D).writes).toStrictEqual([
      { kind: 'archive', id: 't' },
      { kind: 'archive', id: 'c' },
    ]);
  });

  it('is a no-op with no row on or after D (Scenario: Un-ticking a cell that is not ticked)', () => {
    expect(planEligibility([], untick, D).writes).toStrictEqual([]);
    expect(planEligibility([row('a', '2026-09-01', '2026-10-04')], untick, D).writes).toStrictEqual(
      [],
    );
  });

  it('ignores home_allowed on an un-tick (no row is written for it)', () => {
    expect(planEligibility([], { eligible: false, home_allowed: true }, D).writes).toStrictEqual(
      [],
    );
  });
});

describe('planEligibility — row order', () => {
  it('reads unsorted rows by effective_from', () => {
    const rows = [row('b', '2026-10-20'), row('a', '2026-09-01', '2026-10-19')];
    expect(planEligibility(rows, untick, '2026-10-12').writes).toStrictEqual([
      { kind: 'update', id: 'a', effective_to: '2026-10-11' },
      { kind: 'archive', id: 'b' },
    ]);
  });

  it('puts every update and archive before the insert of the same key (eligibility_one_open)', () => {
    const plan = planEligibility([row('a', '2026-09-01')], tick(true), D);
    expect(plan.writes.map((write) => write.kind)).toStrictEqual(['update', 'insert']);
  });
});
