import { describe, expect, it } from 'vitest';

import type { ActiveShift } from '../repositories/shifts.repository.js';
import {
  blockOfShift,
  blocksOf,
  earlyLeaveMinutes,
  lateMinutes,
  matchBlock,
} from './work-blocks.js';

// add-attendance-clock task 3.1 — WorkBlocks (P5-RULE-14 · design D6 · owner C8 / C9): merged segments, the
// 120-minute span, blocks already matched, late and early-leave minutes (floored).
const B1 = '00000000-0000-7000-8000-0000000000b1';
const B3 = '00000000-0000-7000-8000-0000000000b3';
const EMPLOYEE = '00000000-0000-7000-8000-00000000e001';

let counter = 0;
function shift(branch: string, date: string, from: string, to: string): ActiveShift {
  counter += 1;
  const id = `00000000-0000-7000-8000-${String(counter).padStart(12, '0')}`;
  const endDate = to === '00:00' ? nextDay(date) : date;
  return {
    id,
    employee_id: EMPLOYEE,
    branch_id: branch,
    shift_date: date,
    starts_at: new Date(`${date}T${from}:00+06:30`),
    ends_at: new Date(`${endDate}T${to}:00+06:30`),
  };
}
const nextDay = (date: string): string => {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
};
const at = (iso: string) => new Date(`${iso}+06:30`);

describe('add-attendance-clock · attendance · WorkBlocks.blocksOf', () => {
  it("U Kyaw Zin's day: two blocks — B1 until 1:00 PM, B3 from 2:00 PM", () => {
    const blocks = blocksOf([
      shift(B3, '2026-10-05', '14:00', '20:00'),
      shift(B1, '2026-10-05', '08:00', '13:00'),
    ]);
    expect(blocks.map((block) => [block.branch_id, block.starts_at, block.ends_at])).toEqual([
      [B1, at('2026-10-05T08:00:00'), at('2026-10-05T13:00:00')],
      [B3, at('2026-10-05T14:00:00'), at('2026-10-05T20:00:00')],
    ]);
  });

  it('merges shifts of one branch that touch, and keeps a gap or another branch apart', () => {
    const blocks = blocksOf([
      shift(B3, '2026-10-05', '09:00', '13:00'),
      shift(B3, '2026-10-05', '13:00', '20:00'),
      shift(B3, '2026-10-06', '09:00', '12:00'),
      shift(B3, '2026-10-06', '12:30', '15:00'),
      shift(B1, '2026-10-07', '09:00', '12:00'),
      shift(B3, '2026-10-07', '12:00', '15:00'),
    ]);
    expect(blocks.map((block) => block.shifts.length)).toEqual([2, 1, 1, 1, 1]);
    expect(blocks[0]?.ends_at).toEqual(at('2026-10-05T20:00:00'));
  });
});

describe('add-attendance-clock · attendance · WorkBlocks.matchBlock', () => {
  const blocks = blocksOf([shift(B3, '2026-10-05', '09:00', '20:00')]);

  it('the span opens 120 minutes before the start: 7:00 AM matches, 6:59 AM does not', () => {
    expect(matchBlock(blocks, at('2026-10-05T07:00:00'), new Set())).not.toBeNull();
    expect(matchBlock(blocks, at('2026-10-05T06:59:59'), new Set())).toBeNull();
  });

  it('a clock-in after the block ended matches nothing', () => {
    expect(matchBlock(blocks, at('2026-10-05T20:00:00'), new Set())).toBeNull();
    expect(matchBlock(blocks, at('2026-10-05T19:59:00'), new Set())).not.toBeNull();
  });

  it('a block already matched by another record is skipped — the second clock-in takes the next block', () => {
    const two = blocksOf([
      shift(B3, '2026-10-05', '09:00', '12:00'),
      shift(B3, '2026-10-05', '12:30', '20:00'),
    ]);
    const first = matchBlock(two, at('2026-10-05T11:50:00'), new Set());
    expect(first?.block.starts_at).toEqual(at('2026-10-05T09:00:00'));
    const matched = new Set(first === null ? [] : first.block.shifts.map((s) => s.id));
    const second = matchBlock(two, at('2026-10-05T11:50:00'), matched);
    expect(second?.block.starts_at).toEqual(at('2026-10-05T12:30:00'));
    expect(
      matchBlock(
        two,
        at('2026-10-05T11:50:00'),
        new Set(two.flatMap((b) => b.shifts.map((s) => s.id))),
      ),
    ).toBeNull();
  });

  it("a 11:30 PM clock-in matches a 00:00 shift of the next date (the block's span reaches back)", () => {
    const next = blocksOf([shift(B3, '2026-10-06', '00:00', '08:00')]);
    const match = matchBlock(next, at('2026-10-05T23:30:00'), new Set());
    expect(match?.shift.shift_date).toBe('2026-10-06');
  });

  it('R1-14: segments 9–13 + 13–20, clock-in 1:05 PM → shift 2 with late 5; the first shift is wholly missed', () => {
    const merged = blocksOf([
      shift(B3, '2026-10-05', '09:00', '13:00'),
      shift(B3, '2026-10-05', '13:00', '20:00'),
    ]);
    const match = matchBlock(merged, at('2026-10-05T13:05:00'), new Set());
    expect(match?.shift).toBe(merged[0]?.shifts[1]);
    expect(match === null ? -1 : lateMinutes(match.shift, at('2026-10-05T13:05:00'))).toBe(5);
  });
});

describe('add-attendance-clock · attendance · WorkBlocks minutes', () => {
  const morning = shift(B3, '2026-10-05', '09:00', '13:00');

  it('late minutes are floored and never negative', () => {
    expect(lateMinutes(morning, at('2026-10-05T09:12:59'))).toBe(12);
    expect(lateMinutes(morning, at('2026-10-05T09:00:00'))).toBe(0);
    expect(lateMinutes(morning, at('2026-10-05T08:40:00'))).toBe(0);
  });

  it('early leave is measured against the last shift of the block that started before the clock-out', () => {
    const merged = blocksOf([morning, shift(B3, '2026-10-05', '13:00', '20:00')]);
    const [block] = merged;
    if (block === undefined) throw new Error('no block');
    expect(earlyLeaveMinutes(block, at('2026-10-05T19:30:30'))).toMatchObject({ minutes: 29 });
    expect(earlyLeaveMinutes(block, at('2026-10-05T20:30:00'))).toMatchObject({ minutes: 0 });
    // Left at 12:30 PM: the second shift never started, so the first one's 30 minutes are the early leave.
    const early = earlyLeaveMinutes(block, at('2026-10-05T12:30:00'));
    expect(early?.shift).toBe(block.shifts[0]);
    expect(early?.minutes).toBe(30);
    expect(earlyLeaveMinutes(block, at('2026-10-05T08:00:00'))).toBeNull();
  });

  it('finds the block of a shift', () => {
    const blocks = blocksOf([morning]);
    expect(blockOfShift(blocks, morning.id)).toBe(blocks[0]);
    expect(blockOfShift(blocks, 'x')).toBeNull();
  });
});
