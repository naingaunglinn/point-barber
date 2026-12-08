import { AttendanceExceptionType, ClockOutSource, DayPortion, LeaveStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { ActiveShift } from '../repositories/shifts.repository.js';
import {
  type ExpectedInput,
  type ExpectedLeave,
  type ExpectedRecord,
  expectedExceptions,
} from './expected-exceptions.js';

// add-attendance-records task 4.1 — ExpectedExceptions (P5-RULE-14 · design D5 · owner C8 / C9 · AR7 ★): LATE and
// EARLY_LEAVE per record beyond the grace, ABSENT per ended shift, the leave cover with half days, review R1-14's
// two segments, INCOMPLETE only before today. Monday 05/Oct/2026, Myanmar Time.
const B3 = '00000000-0000-7000-8000-0000000000b3';
const B1 = '00000000-0000-7000-8000-0000000000b1';
const EMPLOYEE = '00000000-0000-7000-8000-00000000e005';
const DATE = '2026-10-05';
const at = (time: string, date = DATE) => new Date(`${date}T${time}:00+06:30`);

let counter = 0;
const id = (): string => `00000000-0000-7000-8000-${String((counter += 1)).padStart(12, '0')}`;

function shift(branch: string, from: string, to: string, date = DATE): ActiveShift {
  return {
    id: id(),
    employee_id: EMPLOYEE,
    branch_id: branch,
    shift_date: date,
    starts_at: at(from, date),
    ends_at: at(to, date),
  };
}

function record(
  shiftRow: ActiveShift | null,
  clockIn: string,
  clockOut: string | null = null,
  source: number | null = null,
): ExpectedRecord {
  return {
    id: id(),
    branch_id: shiftRow?.branch_id ?? B3,
    clock_in_at: at(clockIn),
    clock_out_at: clockOut === null ? null : at(clockOut),
    clock_out_source: clockOut === null ? null : (source ?? ClockOutSource.SELF),
    schedule_shift_id: shiftRow?.id ?? null,
  };
}

function leave(portion: number, status: number = LeaveStatus.APPROVED): ExpectedLeave {
  return { id: id(), status, start_date: DATE, end_date: DATE, day_portion: portion };
}

function run(overrides: Partial<ExpectedInput> & Pick<ExpectedInput, 'shifts'>) {
  return expectedExceptions({
    date: DATE,
    records: [],
    leaves: [],
    closed_branch_ids: new Set(),
    grace: 0,
    cutoff: '13:00',
    today: DATE,
    now: at('18:15'),
    ...overrides,
  });
}

const shape = (result: ReturnType<typeof run>) =>
  result.exceptions.map((e) => [e.exception_type, e.schedule_shift_id, e.minutes]);

describe('add-attendance-records · ExpectedExceptions · LATE and EARLY_LEAVE', () => {
  it("Ko Min's 10:12 AM clock-in on his 10:00 AM shift is LATE 12", () => {
    const s = shift(B3, '10:00', '20:00');
    const result = run({ shifts: [s], records: [record(s, '10:12')], now: at('10:30') });
    expect(shape(result)).toEqual([[AttendanceExceptionType.LATE, s.id, 12]]);
  });

  it('minutes equal to the grace give nothing; one more minute gives an exception', () => {
    const s = shift(B3, '10:00', '20:00');
    const records = [record(s, '10:10')];
    expect(run({ shifts: [s], records, grace: 10, now: at('10:30') }).exceptions).toEqual([]);
    expect(
      run({ shifts: [s], records: [record(s, '10:11')], grace: 10, now: at('10:30') }).exceptions,
    ).toHaveLength(1);
  });

  it('leaving 30 minutes early is EARLY_LEAVE 30 on the last attended shift', () => {
    const s = shift(B3, '10:00', '20:00');
    const result = run({ shifts: [s], records: [record(s, '10:00', '19:30')] });
    expect(shape(result)).toEqual([[AttendanceExceptionType.EARLY_LEAVE, s.id, 30]]);
  });

  it('a clock-out at the shift end, or after it, is not early', () => {
    const s = shift(B3, '10:00', '20:00');
    expect(run({ shifts: [s], records: [record(s, '10:00', '20:00')] }).exceptions).toEqual([]);
  });

  it('a record with no stored shift, or whose shift is gone, has no LATE or EARLY_LEAVE', () => {
    const s = shift(B3, '10:00', '20:00');
    const gone = shift(B3, '10:00', '20:00');
    expect(run({ shifts: [s], records: [record(null, '10:30', '11:00')] }).exceptions).toEqual([]);
    expect(
      run({ shifts: [s], records: [record(gone, '10:30')], now: at('11:00') }).exceptions,
    ).toEqual([]);
  });

  it('R1-14: segments 9–13 and 13–20, clock-in 13:05 → LATE 5 on the second, ABSENT on the first', () => {
    const first = shift(B3, '09:00', '13:00');
    const second = shift(B3, '13:00', '20:00');
    const result = run({
      shifts: [first, second],
      records: [record(second, '13:05')],
      now: at('14:00'),
    });
    expect(shape(result)).toEqual([
      [AttendanceExceptionType.LATE, second.id, 5],
      [AttendanceExceptionType.ABSENT, first.id, null],
    ]);
  });
});

describe('add-attendance-records · ExpectedExceptions · ABSENT', () => {
  it("Ma Hnin's 9–6 shift with no record is ABSENT once it ended", () => {
    const s = shift(B3, '09:00', '18:00');
    expect(shape(run({ shifts: [s], now: at('18:15') }))).toEqual([
      [AttendanceExceptionType.ABSENT, s.id, null],
    ]);
  });

  it('a shift ending exactly now has ended; one minute before has not', () => {
    const s = shift(B3, '09:00', '18:00');
    expect(run({ shifts: [s], now: at('18:00') }).exceptions).toHaveLength(1);
    expect(run({ shifts: [s], now: at('17:59') }).exceptions).toEqual([]);
  });

  it('an open record that began inside the shift, or a closed one that overlaps it, attends it', () => {
    const s = shift(B3, '09:00', '18:00');
    expect(run({ shifts: [s], records: [record(null, '17:00')] }).exceptions).toEqual([]);
    expect(run({ shifts: [s], records: [record(null, '08:00', '09:01')] }).exceptions).toEqual([]);
  });

  it('a record that ended exactly at the start, or began exactly at the end, does not attend it', () => {
    const s = shift(B3, '09:00', '18:00');
    const before = record(null, '07:00', '09:00');
    const after = record(null, '18:00');
    expect(run({ shifts: [s], records: [before], now: at('19:00') }).exceptions).toHaveLength(1);
    expect(
      run({ shifts: [s], records: [after], now: at('19:00') }).exceptions.map(
        (e) => e.exception_type,
      ),
    ).toContain(AttendanceExceptionType.ABSENT);
  });

  it("a record at another branch does not attend the shift (U Kyaw Zin's B3 shift)", () => {
    const b1 = shift(B1, '09:00', '13:00');
    const b3 = shift(B3, '14:00', '20:00');
    const atB1 = { ...record(b1, '09:00', '13:00') };
    const result = run({ shifts: [b1, b3], records: [atB1], now: at('20:15') });
    expect(shape(result)).toEqual([[AttendanceExceptionType.ABSENT, b3.id, null]]);
  });

  it('a branch closure that date means no ABSENT for that branch only', () => {
    const b1 = shift(B1, '09:00', '13:00');
    const b3 = shift(B3, '14:00', '20:00');
    const result = run({ shifts: [b1, b3], closed_branch_ids: new Set([B3]), now: at('20:15') });
    expect(result.exceptions.map((e) => e.schedule_shift_id)).toEqual([b1.id]);
  });

  it("another date's shift is not examined (the next date is read only for blocks)", () => {
    const tomorrow = shift(B3, '09:00', '18:00', '2026-10-06');
    expect(run({ shifts: [tomorrow], now: at('19:00', '2026-10-06') }).exceptions).toEqual([]);
  });
});

describe('add-attendance-records · ExpectedExceptions · leave cover (AR7)', () => {
  it('an APPROVED FULL leave covers the shift: no ABSENT, reported as covered with its status', () => {
    const s = shift(B3, '09:00', '18:00');
    const l = leave(DayPortion.FULL);
    const result = run({ shifts: [s], leaves: [l] });
    expect(result.exceptions).toEqual([]);
    expect(result.covered).toEqual([
      { schedule_shift_id: s.id, leave_id: l.id, leave_status: LeaveStatus.APPROVED },
    ]);
  });

  it('a PENDING leave covers it too, reported with its status', () => {
    const s = shift(B3, '09:00', '18:00');
    const l = leave(DayPortion.FULL, LeaveStatus.PENDING);
    expect(run({ shifts: [s], leaves: [l] }).covered[0]?.leave_status).toBe(LeaveStatus.PENDING);
  });

  it('an APPROVED leave wins over a PENDING one on the same shift', () => {
    const s = shift(B3, '09:00', '18:00');
    const pending = leave(DayPortion.MORNING, LeaveStatus.PENDING);
    const approved = leave(DayPortion.FULL);
    expect(run({ shifts: [s], leaves: [pending, approved] }).covered[0]?.leave_id).toBe(
      approved.id,
    );
  });

  it('MORNING (00:00 to the 13:00 cut-off) covers 9–13 but not 13–20; AFTERNOON the reverse', () => {
    const morning = shift(B3, '09:00', '13:00');
    const afternoon = shift(B3, '13:00', '20:00');
    const m = run({
      shifts: [morning, afternoon],
      leaves: [leave(DayPortion.MORNING)],
      now: at('20:15'),
    });
    expect(m.covered.map((c) => c.schedule_shift_id)).toEqual([morning.id]);
    expect(m.exceptions.map((e) => e.schedule_shift_id)).toEqual([afternoon.id]);
    const a = run({
      shifts: [morning, afternoon],
      leaves: [leave(DayPortion.AFTERNOON)],
      now: at('20:15'),
    });
    expect(a.covered.map((c) => c.schedule_shift_id)).toEqual([afternoon.id]);
    expect(a.exceptions.map((e) => e.schedule_shift_id)).toEqual([morning.id]);
  });

  it('a leave of other dates covers nothing', () => {
    const s = shift(B3, '09:00', '18:00');
    const other = { ...leave(DayPortion.FULL), start_date: '2026-10-12', end_date: '2026-10-12' };
    expect(run({ shifts: [s], leaves: [other] }).exceptions).toHaveLength(1);
  });

  it('a record beats a leave: the attended shift is neither ABSENT nor covered', () => {
    const s = shift(B3, '09:00', '18:00');
    const result = run({
      shifts: [s],
      records: [record(s, '09:00')],
      leaves: [leave(DayPortion.FULL)],
    });
    expect(result).toEqual({ exceptions: [], covered: [] });
  });
});

describe('add-attendance-records · ExpectedExceptions · INCOMPLETE', () => {
  it("is expected for an earlier date's open record and for one closed by the rule", () => {
    const open = record(null, '09:00');
    const auto = record(null, '09:00', '18:00', ClockOutSource.AUTO_SHIFT_END);
    const result = run({ shifts: [], records: [open, auto], today: '2026-10-06' });
    expect(result.exceptions.map((e) => [e.exception_type, e.attendance_record_id])).toEqual([
      [AttendanceExceptionType.INCOMPLETE, open.id],
      [AttendanceExceptionType.INCOMPLETE, auto.id],
    ]);
  });

  it("is never expected for today's records (the 23:55 run owns them) nor for a manual or self close", () => {
    const open = record(null, '09:00');
    expect(run({ shifts: [], records: [open] }).exceptions).toEqual([]);
    const closed = record(null, '09:00', '18:00', ClockOutSource.MANUAL);
    expect(run({ shifts: [], records: [closed], today: '2026-10-06' }).exceptions).toEqual([]);
  });
});
