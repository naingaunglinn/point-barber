import { describe, expect, it } from 'vitest';

import { LEAVE_HALF_DAY_CUTOFF } from '../leave/leave-interval.rule.js';
import type { LeaveRow } from '../repositories/leaves.repository.js';
import { leaveBlocks } from './leave-blocks.js';

// add-schedule-roster task 1.5 — the leave blocks of P2.SHF.01 / 02 (design D9 · D-LV-04 · D-LV-05): one
// block per covered date of the range, MORNING until the cut-off, AFTERNOON from it, ordered by start then
// employee. Pure: the rows come from `LeavesRepository.blocksFor`.
const MIN = '0199a3f2-0000-7000-8002-000000000005';
const AUNG = '0199a3f2-0000-7000-8002-000000000004';
const TYPE = '0199a3f2-0000-7000-8010-000000000001';
const row = (
  id: string,
  employee: string,
  start: string,
  end: string,
  portion: number,
  status: number,
): LeaveRow => ({
  id,
  employee_id: employee,
  leave_type_id: TYPE,
  start_date: start,
  end_date: end,
  day_portion: portion,
  status,
});
const WEEK = { from: '2026-10-05', to: '2026-10-11' };

describe('add-schedule-roster · leaveBlocks', () => {
  it('Scenario: Leave blocks — a FULL day and a MORNING half, in start order', () => {
    const blocks = leaveBlocks(
      [
        row('b', AUNG, '2026-10-09', '2026-10-09', 2, 1),
        row('a', MIN, '2026-10-07', '2026-10-07', 1, 2),
      ],
      WEEK,
      LEAVE_HALF_DAY_CUTOFF,
    );
    expect(blocks.map((b) => [b.employee_id, b.start_at, b.end_at, b.status])).toStrictEqual([
      [MIN, '2026-10-07T00:00:00+06:30', '2026-10-08T00:00:00+06:30', 2],
      [AUNG, '2026-10-09T00:00:00+06:30', '2026-10-09T13:00:00+06:30', 1],
    ]);
  });

  it('Scenario: An afternoon leave starts at the cut-off', () => {
    const [block] = leaveBlocks(
      [row('a', AUNG, '2026-10-14', '2026-10-14', 3, 2)],
      { from: '2026-10-12', to: '2026-10-18' },
      '13:00',
    );
    expect([block?.start_at, block?.end_at]).toStrictEqual([
      '2026-10-14T13:00:00+06:30',
      '2026-10-15T00:00:00+06:30',
    ]);
  });

  it('Scenario: A leave over several dates gives one block per date inside the range', () => {
    const blocks = leaveBlocks([row('a', MIN, '2026-10-04', '2026-10-06', 1, 1)], WEEK, '13:00');
    expect(blocks.map((b) => [b.start_at, b.end_at])).toStrictEqual([
      ['2026-10-05T00:00:00+06:30', '2026-10-06T00:00:00+06:30'],
      ['2026-10-06T00:00:00+06:30', '2026-10-07T00:00:00+06:30'],
    ]);
  });

  it('keeps a block only for a date the employee is assigned, when a predicate is given', () => {
    const blocks = leaveBlocks(
      [row('a', MIN, '2026-10-05', '2026-10-07', 1, 2)],
      WEEK,
      '13:00',
      (_employee, date) => date >= '2026-10-06',
    );
    expect(blocks.map((b) => b.start_at.slice(0, 10))).toStrictEqual(['2026-10-06', '2026-10-07']);
  });

  it('at the same start the lower employee id comes first', () => {
    const blocks = leaveBlocks(
      [
        row('x', MIN, '2026-10-07', '2026-10-07', 1, 2),
        row('y', AUNG, '2026-10-07', '2026-10-07', 1, 2),
      ],
      WEEK,
      '13:00',
    );
    expect(blocks.map((b) => b.employee_id)).toStrictEqual([AUNG, MIN]);
  });
});
