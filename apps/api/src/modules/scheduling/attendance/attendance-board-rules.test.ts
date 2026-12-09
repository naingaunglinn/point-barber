import {
  AttendanceExceptionStatus as Status,
  AttendanceExceptionType as Type,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type CountedRecord, monthCounts, todayState } from './attendance-board-rules.js';

// add-attendance-records task 5.4 — the pure rules of P5.ATR.08 (AR3 ★ · P5-RULE-07) and P5.ATR.09 (AR2 ★).
const T = (time: string, date = '2026-10-05') => new Date(`${date}T${time}:00+06:30`);

const record = (over: Partial<CountedRecord> = {}): CountedRecord => ({
  business_date: '2026-10-03',
  method: 1,
  clock_in_at: T('10:00', '2026-10-03'),
  clock_out_at: T('20:00', '2026-10-03'),
  schedule_shift_id: 'shift',
  ...over,
});
const held = (type: number, status: number, date: string, minutes: number | null = null) => ({
  business_date: date,
  exception_type: type,
  status,
  minutes,
});

describe("add-attendance-records · attendance · the month's counts (AR3 ★)", () => {
  it("Scenario: Ko Min's October so far — 4 / 2 / 600 / 1 / 5 / 1 / 1 / 1 and the status counts", () => {
    const counts = monthCounts({
      shift_dates: ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-05'],
      records: [
        record(),
        record({
          business_date: '2026-10-05',
          method: 2,
          clock_in_at: T('10:05'),
          clock_out_at: null,
        }),
      ],
      exceptions: [
        held(Type.ABSENT, Status.EXCUSED, '2026-10-01'),
        held(Type.ABSENT, Status.OPEN, '2026-10-02'),
        held(Type.INCOMPLETE, Status.OPEN, '2026-10-03'),
        held(Type.LATE, Status.OPEN, '2026-10-05', 5),
      ],
    });
    expect(counts).toStrictEqual({
      scheduled_days: 4,
      present_days: 2,
      worked_minutes: 600,
      late_count: 1,
      late_minutes: 5,
      early_leave_count: 0,
      absent_days: 1,
      incomplete_count: 1,
      manual_count: 1,
      exceptions_by_status: { open: 3, excused: 1, confirmed: 0, leave: 0, void: 0 },
    });
  });

  it('Scenario: Half a day — an OPEN ABSENT on a date another shift was attended counts 0.5', () => {
    const counts = monthCounts({
      shift_dates: ['2026-10-05'],
      records: [record({ business_date: '2026-10-05' })],
      exceptions: [held(Type.ABSENT, Status.OPEN, '2026-10-05')],
    });
    expect(counts.absent_days).toBe(0.5);
  });

  it('two absences on one date count one date; a CONFIRMED ABSENT counts, an EXCUSED, LEAVE or VOID one does not', () => {
    const counts = monthCounts({
      shift_dates: [],
      records: [],
      exceptions: [
        held(Type.ABSENT, Status.OPEN, '2026-10-02'),
        held(Type.ABSENT, Status.CONFIRMED, '2026-10-02'),
        held(Type.ABSENT, Status.CONFIRMED, '2026-10-03'),
        held(Type.ABSENT, Status.EXCUSED, '2026-10-04'),
        held(Type.ABSENT, Status.LEAVE, '2026-10-05'),
        held(Type.ABSENT, Status.VOID, '2026-10-06'),
      ],
    });
    expect(counts.absent_days).toBe(2);
    expect(counts.exceptions_by_status).toStrictEqual({
      open: 1,
      excused: 1,
      confirmed: 2,
      leave: 1,
      void: 1,
    });
  });

  it('late and early-leave counts take OPEN and CONFIRMED only; a VOID INCOMPLETE is not counted', () => {
    const counts = monthCounts({
      shift_dates: [],
      records: [],
      exceptions: [
        held(Type.LATE, Status.OPEN, '2026-10-01', 12),
        held(Type.LATE, Status.CONFIRMED, '2026-10-02', 8),
        held(Type.LATE, Status.EXCUSED, '2026-10-03', 30),
        held(Type.EARLY_LEAVE, Status.OPEN, '2026-10-01', 30),
        held(Type.EARLY_LEAVE, Status.VOID, '2026-10-02', 30),
        held(Type.INCOMPLETE, Status.VOID, '2026-10-03'),
        held(Type.INCOMPLETE, Status.EXCUSED, '2026-10-04'),
      ],
    });
    expect([counts.late_count, counts.late_minutes, counts.early_leave_count]).toStrictEqual([
      2, 20, 1,
    ]);
    expect(counts.incomplete_count).toBe(1);
  });

  it('no rows is all zeros', () => {
    expect(monthCounts({ shift_dates: [], records: [], exceptions: [] })).toMatchObject({
      scheduled_days: 0,
      present_days: 0,
      worked_minutes: 0,
      absent_days: 0,
    });
  });
});

describe('add-attendance-records · attendance · the "who is in" state (AR2 ★)', () => {
  const now = T('10:30');
  const block = (from: string, to: string) => ({ starts_at: T(from), ends_at: T(to) });
  const base = {
    now,
    grace: 0,
    blocks: [block('09:00', '18:00')],
    records: [],
    leave_covers_first_block: false,
    has_absent: false,
  };

  it('Scenario: B3 at 10:30 AM — clocked_in, clocked_in, late, not_yet', () => {
    const open = [{ clock_out_at: null }];
    expect(todayState({ ...base, records: open })).toBe('clocked_in');
    expect(todayState({ ...base, blocks: [block('14:00', '20:00')] })).toBe('not_yet');
    expect(todayState(base)).toBe('late');
  });

  it('Scenario: On leave — a covering leave and no record', () => {
    expect(todayState({ ...base, leave_covers_first_block: true })).toBe('on_leave');
  });

  it('a record beats the leave: the person came in', () => {
    expect(
      todayState({ ...base, leave_covers_first_block: true, records: [{ clock_out_at: null }] }),
    ).toBe('clocked_in');
  });

  it('an open record without a shift today is unscheduled_in; closed ones are clocked_out', () => {
    expect(todayState({ ...base, blocks: [], records: [{ clock_out_at: null }] })).toBe(
      'unscheduled_in',
    );
    expect(todayState({ ...base, records: [{ clock_out_at: T('10:00') }] })).toBe('clocked_out');
    expect(
      todayState({ ...base, records: [{ clock_out_at: T('10:00') }, { clock_out_at: null }] }),
    ).toBe('clocked_in');
  });

  it('an OPEN ABSENT with no record is absent, before late', () => {
    expect(todayState({ ...base, has_absent: true })).toBe('absent');
  });

  it('late needs the block started more than the grace ago: exactly at the grace is not_yet', () => {
    const atGrace = { ...base, grace: 90 };
    expect(todayState(atGrace)).toBe('not_yet');
    expect(todayState({ ...atGrace, grace: 89 })).toBe('late');
  });
});
