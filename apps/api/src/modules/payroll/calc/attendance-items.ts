import {
  AttendanceExceptionStatus,
  type BusinessDate,
  LeaveStatus,
  type Mmk,
  PayrollAttendanceItemType,
  multiplyMoney,
} from '@point/shared';

import { type AbsentRateBasis, dailyRate } from './daily-rate.js';
import { dayOf } from './period.js';

// The attendance and unpaid-leave items of one entry (P5-RULE-07 · D-PAYR-05 · F-P5-05 · owners C8, C9,
// RN4 = A). Pure functions on plain input records: the ports of the later tasks hand these shapes over,
// and Calculate folds the items into the AUTO lines. Every list is per employee.

/** part5 — attendance_exceptions.exception_type; only 1 – 3 reach payroll, INCOMPLETE never does. */
export const ExceptionType = { LATE: 1, EARLY_LEAVE: 2, ABSENT: 3, INCOMPLETE: 4 } as const;
/** part2 — leaves.day_portion. */
export const LeavePortion = { FULL: 1, MORNING: 2, AFTERNOON: 3 } as const;
/** `payroll.late_deduction_mode` and `payroll.early_leave_deduction_mode`. */
export const DeductionMode = { OFF: 0, FIXED_PER_OCCURRENCE: 1, PER_MINUTE: 2 } as const;

/** The deduction rules of the run's `rules_snapshot` that the items read. */
export interface AttendanceRules {
  readonly late_deduction_mode: number;
  readonly late_deduction_amount: Mmk;
  readonly early_leave_deduction_mode: number;
  readonly early_leave_deduction_amount: Mmk;
  /** N: every N counted lates become one absent day; 0 = off. */
  readonly late_count_to_absent: number;
  readonly absent_daily_rate_basis: AbsentRateBasis;
  readonly absent_deduction_enabled: boolean;
  readonly unpaid_leave_deduction_enabled: boolean;
}

export interface Period {
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

export interface ExceptionInput {
  readonly id: string;
  readonly date: BusinessDate;
  readonly type: number;
  readonly status: number;
  readonly minutes: number | null;
  readonly shift_id: string | null;
}

export interface ShiftInput {
  readonly id: string;
  readonly date: BusinessDate;
  readonly starts_at: Date;
  readonly ends_at: Date;
}

/** A non-voided attendance record; `out_at` null = still open. */
export interface RecordInput {
  readonly date: BusinessDate;
  readonly in_at: Date;
  readonly out_at: Date | null;
}

export interface LeaveInput {
  readonly id: string;
  readonly status: number;
  /** The leave type's `is_paid` at calculation. */
  readonly is_paid: boolean;
  readonly portion: number;
  readonly from: BusinessDate;
  readonly to: BusinessDate;
}

/** One `payroll_attendance_items` row before it is stored. */
export interface AttendanceItem {
  readonly item_type: PayrollAttendanceItemType;
  readonly item_date: BusinessDate;
  readonly attendance_exception_id: string | null;
  readonly leave_id: string | null;
  readonly minutes: number | null;
  readonly day_portion: 0.5 | 1 | null;
  readonly auto_deduction_amount: Mmk;
}

/** What the day-priced items need: the rules, the employee's active shifts and the salary of a date. */
export interface RateContext {
  readonly rules: AttendanceRules;
  /** The employee's active shifts of every calendar month the items fall in (basis 3 counts them). */
  readonly shifts: readonly ShiftInput[];
  /** The monthly salary effective on the date, not prorated (`SalaryReads.effectiveOn`). */
  basicOn(date: BusinessDate): Mmk;
}

const ZERO = 0n as Mmk;
const DAY_MS = 86_400_000;

const inPeriod = (date: BusinessDate, period: Period): boolean =>
  date >= period.from && date <= period.to;
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const deductible = (row: ExceptionInput, type: number, period: Period): boolean =>
  row.type === type &&
  (row.status === AttendanceExceptionStatus.OPEN ||
    row.status === AttendanceExceptionStatus.CONFIRMED) &&
  inPeriod(row.date, period);

/** The price of a late or early-leave occurrence by its mode (0 OFF · 1 fixed · 2 per minute). */
function perOccurrence(mode: number, unit: Mmk, minutes: number): Mmk {
  if (mode === DeductionMode.FIXED_PER_OCCURRENCE) return unit;
  return mode === DeductionMode.PER_MINUTE ? multiplyMoney(unit, minutes) : ZERO;
}

function minuteItems(
  exceptions: readonly ExceptionInput[],
  period: Period,
  type: number,
  itemType: PayrollAttendanceItemType,
  mode: number,
  unit: Mmk,
): AttendanceItem[] {
  return exceptions
    .filter((row) => deductible(row, type, period))
    .sort((a, b) => compare(a.date, b.date) || compare(a.id, b.id))
    .map((row) => ({
      item_type: itemType,
      item_date: row.date,
      attendance_exception_id: row.id,
      leave_id: null,
      minutes: row.minutes ?? 0,
      day_portion: null,
      auto_deduction_amount: perOccurrence(mode, unit, row.minutes ?? 0),
    }));
}

/** One LATE item per OPEN or CONFIRMED exception of the period, the full minutes (grace is applied earlier). */
export function lateItems(
  exceptions: readonly ExceptionInput[],
  period: Period,
  rules: AttendanceRules,
): AttendanceItem[] {
  return minuteItems(
    exceptions,
    period,
    ExceptionType.LATE,
    PayrollAttendanceItemType.LATE,
    rules.late_deduction_mode,
    rules.late_deduction_amount,
  );
}

/** The same for EARLY_LEAVE, with the early-leave mode and amount. */
export function earlyItems(
  exceptions: readonly ExceptionInput[],
  period: Period,
  rules: AttendanceRules,
): AttendanceItem[] {
  return minuteItems(
    exceptions,
    period,
    ExceptionType.EARLY_LEAVE,
    PayrollAttendanceItemType.EARLY_LEAVE,
    rules.early_leave_deduction_mode,
    rules.early_leave_deduction_amount,
  );
}

/** The distinct dates with an active shift in the calendar month of `date` (the divisor of basis 3). */
function scheduledDaysInMonth(shifts: readonly ShiftInput[], date: BusinessDate): number {
  const month = date.slice(0, 7);
  return new Set(shifts.filter((shift) => shift.date.startsWith(month)).map((shift) => shift.date))
    .size;
}

/** The price of a day or half a day on `date`: the salary of that date by the snapshot basis. */
function dayPrice(context: RateContext, date: BusinessDate, portion: 0.5 | 1): Mmk {
  return dailyRate(
    context.rules.absent_daily_rate_basis,
    context.basicOn(date),
    portion,
    scheduledDaysInMonth(context.shifts, date),
  );
}

const overlaps = (record: RecordInput, shift: ShiftInput): boolean =>
  record.in_at < shift.ends_at && (record.out_at ?? shift.ends_at) > shift.starts_at;

const coversDate = (leave: LeaveInput, date: BusinessDate): boolean =>
  leave.status === LeaveStatus.APPROVED && leave.from <= date && date <= leave.to;

/**
 * One ABSENT item per date that has an OPEN or CONFIRMED ABSENT exception, linked to the first of the date
 * (shift start, then id). Half a day when another shift was attended that day or an APPROVED half-day leave
 * covers it, else a day. The amount is 0 when `absent_deduction_enabled` is off (the item still exists).
 */
export function absentItems(
  context: RateContext,
  data: {
    readonly exceptions: readonly ExceptionInput[];
    readonly records: readonly RecordInput[];
    readonly leaves: readonly LeaveInput[];
    readonly period: Period;
  },
): AttendanceItem[] {
  const startOf = (row: ExceptionInput): number =>
    context.shifts.find((shift) => shift.id === row.shift_id)?.starts_at.getTime() ?? 0;
  const ordered = data.exceptions
    .filter((row) => deductible(row, ExceptionType.ABSENT, data.period))
    .sort((a, b) => startOf(a) - startOf(b) || compare(a.id, b.id));
  const first = new Map<BusinessDate, ExceptionInput>();
  for (const row of ordered) if (!first.has(row.date)) first.set(row.date, row);
  return [...first.values()]
    .sort((a, b) => compare(a.date, b.date))
    .map((row) => {
      const attendedOther = context.shifts.some(
        (shift) =>
          shift.date === row.date &&
          shift.id !== row.shift_id &&
          data.records.some((record) => record.date === row.date && overlaps(record, shift)),
      );
      const halfLeave = data.leaves.some(
        (leave) => leave.portion !== LeavePortion.FULL && coversDate(leave, row.date),
      );
      const portion = attendedOther || halfLeave ? 0.5 : 1;
      return {
        item_type: PayrollAttendanceItemType.ABSENT,
        item_date: row.date,
        attendance_exception_id: row.id,
        leave_id: null,
        minutes: null,
        day_portion: portion,
        auto_deduction_amount: context.rules.absent_deduction_enabled
          ? dayPrice(context, row.date, portion)
          : ZERO,
      };
    });
}

const nextDay = (date: BusinessDate): BusinessDate =>
  dayOf(Date.parse(`${date}T00:00:00Z`) + DAY_MS);

/**
 * One UNPAID_LEAVE item per date of the period for each APPROVED leave whose type is unpaid, on the dates
 * where the employee has an active shift: a day for FULL, half a day for MORNING or AFTERNOON. The amount
 * is 0 when `unpaid_leave_deduction_enabled` is off.
 */
export function unpaidLeaveItems(
  context: RateContext,
  data: { readonly leaves: readonly LeaveInput[]; readonly period: Period },
): AttendanceItem[] {
  const shiftDates = new Set(context.shifts.map((shift) => shift.date));
  const items: AttendanceItem[] = [];
  for (const leave of data.leaves) {
    if (leave.status !== LeaveStatus.APPROVED || leave.is_paid) continue;
    const portion = leave.portion === LeavePortion.FULL ? 1 : 0.5;
    const last = leave.to < data.period.to ? leave.to : data.period.to;
    let date = leave.from > data.period.from ? leave.from : data.period.from;
    for (; date <= last; date = nextDay(date)) {
      if (!shiftDates.has(date)) continue;
      items.push({
        item_type: PayrollAttendanceItemType.UNPAID_LEAVE,
        item_date: date,
        attendance_exception_id: null,
        leave_id: leave.id,
        minutes: null,
        day_portion: portion,
        auto_deduction_amount: context.rules.unpaid_leave_deduction_enabled
          ? dayPrice(context, date, portion)
          : ZERO,
      });
    }
  }
  return items.sort((a, b) => compare(a.item_date, b.item_date));
}

/**
 * N counted lates make one absent day (owner RN4 = A): the LATE items in the order of date, then exception
 * id, every full N of them one LATE_TO_ABSENT item dated the last late of its group, a full day at that
 * date's rate and NOT switched off by `absent_deduction_enabled`. The N lates of a group carry 0; lates
 * beyond the last full group keep their own amount. N = 0 converts nothing.
 */
export function lateToAbsent(
  context: RateContext,
  lates: readonly AttendanceItem[],
): { lates: AttendanceItem[]; converted: AttendanceItem[] } {
  const size = context.rules.late_count_to_absent;
  const ordered = [...lates].sort(
    (a, b) =>
      compare(a.item_date, b.item_date) ||
      compare(a.attendance_exception_id ?? '', b.attendance_exception_id ?? ''),
  );
  const groups = size > 0 ? Math.floor(ordered.length / size) : 0;
  const converted: AttendanceItem[] = [];
  for (let group = 1; group <= groups; group += 1) {
    const date = ordered[group * size - 1]?.item_date ?? '';
    converted.push({
      item_type: PayrollAttendanceItemType.LATE_TO_ABSENT,
      item_date: date,
      attendance_exception_id: null,
      leave_id: null,
      minutes: null,
      day_portion: 1,
      auto_deduction_amount: dayPrice(context, date, 1),
    });
  }
  return {
    lates: ordered.map((item, index) =>
      index < groups * size ? { ...item, auto_deduction_amount: ZERO } : item,
    ),
    converted,
  };
}
