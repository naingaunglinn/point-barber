import {
  AttendanceExceptionStatus as Status,
  LeaveStatus,
  type Mmk,
  moneyToWire,
  PayrollAttendanceItemType as ItemType,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import {
  type AttendanceRules,
  DeductionMode,
  ExceptionType,
  type ExceptionInput,
  LeavePortion,
  type LeaveInput,
  type RateContext,
  type ShiftInput,
  absentItems,
  earlyItems,
  lateItems,
  lateToAbsent,
  unpaidLeaveItems,
} from './attendance-items.js';
import { AbsentRateBasis } from './daily-rate.js';
import { dayOf } from './period.js';

// add-payroll-runs task 1.7 / 1.8 (items and late-to-absent) — specs "LATE and EARLY_LEAVE…", "An absence
// costs a day…", "N counted lates make one absent day", "An approved unpaid leave…" (P5-RULE-07 · owners
// C8, C9, RN4 = A). The scenarios are table rows over plain records; September 2026, Ko Min 300,000.
const k = (value: number) => BigInt(value) as Mmk;
const SEPTEMBER = { from: '2026-09-01', to: '2026-09-30' };
const RULES: AttendanceRules = {
  late_deduction_mode: DeductionMode.PER_MINUTE,
  late_deduction_amount: k(100),
  early_leave_deduction_mode: DeductionMode.OFF,
  early_leave_deduction_amount: k(0),
  late_count_to_absent: 0,
  absent_daily_rate_basis: AbsentRateBasis.BASIC_30,
  absent_deduction_enabled: true,
  unpaid_leave_deduction_enabled: true,
};
const at = (date: string, time: string) => new Date(`${date}T${time}:00+06:30`);
const shift = (id: string, date: string, from = '09:00', to = '21:00'): ShiftInput => ({
  id,
  date,
  starts_at: at(date, from),
  ends_at: at(date, to),
});
const exception = (
  id: string,
  date: string,
  type: number,
  status: number,
  minutes: number | null = null,
  shift_id: string | null = null,
): ExceptionInput => ({ id, date, type, status, minutes, shift_id });
const context = (
  rules: Partial<AttendanceRules> = {},
  shifts: ShiftInput[] = [],
  salary = 300_000,
): RateContext => ({ rules: { ...RULES, ...rules }, shifts, basicOn: () => k(salary) });
const amounts = (items: { auto_deduction_amount: Mmk }[]) =>
  items.map((item) => moneyToWire(item.auto_deduction_amount));

describe('lateItems and earlyItems', () => {
  const late = (id: string, date: string, status: number, minutes = 15) =>
    exception(id, date, ExceptionType.LATE, status, minutes);

  it.each([
    ['per minute', DeductionMode.PER_MINUTE, 100, 1_500],
    ['fixed per occurrence', DeductionMode.FIXED_PER_OCCURRENCE, 2_000, 2_000],
    ['mode OFF', DeductionMode.OFF, 100, 0],
  ] as const)('Ko Min, 15 minutes late, %s = %i per unit', (_name, mode, unit, expected) => {
    const items = lateItems([late('e1', '2026-09-03', Status.OPEN)], SEPTEMBER, {
      ...RULES,
      late_deduction_mode: mode,
      late_deduction_amount: k(unit),
    });
    expect(items).toStrictEqual([
      {
        item_type: ItemType.LATE,
        item_date: '2026-09-03',
        attendance_exception_id: 'e1',
        leave_id: null,
        minutes: 15,
        day_portion: null,
        auto_deduction_amount: k(expected),
      },
    ]);
  });

  it('an 11-minute exception counts in full: 1,100', () => {
    expect(
      amounts(lateItems([late('e1', '2026-09-03', Status.OPEN, 11)], SEPTEMBER, RULES)),
    ).toStrictEqual([1_100]);
  });

  it('only OPEN and CONFIRMED lates in the period make an item; EXCUSED, LEAVE, VOID, INCOMPLETE and other dates do not', () => {
    const rows = [
      late('open', '2026-09-01', Status.OPEN),
      late('confirmed', '2026-09-02', Status.CONFIRMED),
      late('excused', '2026-09-03', Status.EXCUSED),
      late('leave', '2026-09-04', Status.LEAVE),
      late('void', '2026-09-05', Status.VOID),
      exception('incomplete', '2026-09-06', ExceptionType.INCOMPLETE, Status.OPEN),
      exception('absent', '2026-09-07', ExceptionType.ABSENT, Status.OPEN),
      late('before', '2026-08-31', Status.OPEN),
      late('after', '2026-10-01', Status.OPEN),
    ];
    expect(
      lateItems(rows, SEPTEMBER, RULES).map((item) => item.attendance_exception_id),
    ).toStrictEqual(['open', 'confirmed']);
  });

  it.each([
    [DeductionMode.OFF, 0, 0],
    [DeductionMode.FIXED_PER_OCCURRENCE, 3_000, 3_000],
    [DeductionMode.PER_MINUTE, 50, 1_000],
  ] as const)('early leave of 20 minutes, mode %i at %i = %i', (mode, unit, expected) => {
    const rows = [exception('e', '2026-09-12', ExceptionType.EARLY_LEAVE, Status.CONFIRMED, 20)];
    const items = earlyItems(rows, SEPTEMBER, {
      ...RULES,
      early_leave_deduction_mode: mode,
      early_leave_deduction_amount: k(unit),
    });
    expect(items).toMatchObject([{ item_type: ItemType.EARLY_LEAVE, minutes: 20 }]);
    expect(amounts(items)).toStrictEqual([expected]);
  });
});

describe('absentItems', () => {
  const absent = (
    id: string,
    date: string,
    shift_id: string | null = null,
    status: number = Status.OPEN,
  ) => exception(id, date, ExceptionType.ABSENT, status, null, shift_id);
  const none = { records: [], leaves: [], period: SEPTEMBER };

  it('a full day, basis 30: 250,000 gives 8,333', () => {
    const items = absentItems(context({}, [], 250_000), {
      ...none,
      exceptions: [absent('a', '2026-09-16')],
    });
    expect(items).toMatchObject([
      { item_type: ItemType.ABSENT, day_portion: 1, attendance_exception_id: 'a' },
    ]);
    expect(amounts(items)).toStrictEqual([8_333]);
  });

  it('one of two shifts attended: half a day, 4,167', () => {
    const shifts = [
      shift('s1', '2026-09-24', '09:00', '13:00'),
      shift('s2', '2026-09-24', '13:00', '21:00'),
    ];
    const records = [
      { date: '2026-09-24', in_at: at('2026-09-24', '09:02'), out_at: at('2026-09-24', '13:00') },
    ];
    const items = absentItems(context({}, shifts, 250_000), {
      ...none,
      records,
      exceptions: [absent('a2', '2026-09-24', 's2')],
    });
    expect(items).toMatchObject([{ day_portion: 0.5 }]);
    expect(amounts(items)).toStrictEqual([4_167]);
  });

  it('both shifts missed: one item linked to the first shift, a full day', () => {
    const shifts = [
      shift('s1', '2026-09-24', '09:00', '13:00'),
      shift('s2', '2026-09-24', '13:00', '21:00'),
    ];
    const items = absentItems(context({}, shifts, 250_000), {
      ...none,
      exceptions: [absent('b-second', '2026-09-24', 's2'), absent('a-first', '2026-09-24', 's1')],
    });
    expect(items).toMatchObject([{ attendance_exception_id: 'a-first', day_portion: 1 }]);
    expect(amounts(items)).toStrictEqual([8_333]);
  });

  it('an APPROVED half-day leave and the other half absent: 0.5, 5,000', () => {
    const leave: LeaveInput = {
      id: 'l1',
      status: LeaveStatus.APPROVED,
      is_paid: true,
      portion: LeavePortion.MORNING,
      from: '2026-09-25',
      to: '2026-09-25',
    };
    const items = absentItems(context(), {
      ...none,
      leaves: [leave],
      exceptions: [absent('a', '2026-09-25')],
    });
    expect(amounts(items)).toStrictEqual([5_000]);
    expect(items).toMatchObject([{ day_portion: 0.5 }]);
  });

  it('a PENDING half-day leave does not halve the day', () => {
    const leave: LeaveInput = {
      id: 'l1',
      status: LeaveStatus.PENDING,
      is_paid: true,
      portion: LeavePortion.MORNING,
      from: '2026-09-25',
      to: '2026-09-25',
    };
    const items = absentItems(context(), {
      ...none,
      leaves: [leave],
      exceptions: [absent('a', '2026-09-25')],
    });
    expect(amounts(items)).toStrictEqual([10_000]);
  });

  it('basis 26 gives 9,615 and basis 3 with 25 shift dates gives 12,000', () => {
    const exceptions = [absent('a', '2026-09-16')];
    expect(
      amounts(
        absentItems(context({ absent_daily_rate_basis: AbsentRateBasis.BASIC_26 }, [], 250_000), {
          ...none,
          exceptions,
        }),
      ),
    ).toStrictEqual([9_615]);
    const dates = Array.from(
      { length: 25 },
      (_, day) => `2026-09-${String(day + 1).padStart(2, '0')}`,
    );
    const shifts = dates.map((date, index) => shift(`s${index}`, date));
    expect(
      amounts(
        absentItems(context({ absent_daily_rate_basis: AbsentRateBasis.SCHEDULED_DAYS }, shifts), {
          ...none,
          exceptions,
        }),
      ),
    ).toStrictEqual([12_000]);
  });

  it('the salary of the item date: 10,000 before the raise, 11,667 after', () => {
    const raised: RateContext = {
      ...context(),
      basicOn: (date) => (date >= '2026-10-15' ? k(350_000) : k(300_000)),
    };
    const items = absentItems(raised, {
      ...none,
      period: { from: '2026-10-01', to: '2026-10-31' },
      exceptions: [absent('a', '2026-10-10'), absent('b', '2026-10-20')],
    });
    expect(amounts(items)).toStrictEqual([10_000, 11_667]);
  });

  it('an EXCUSED exception makes no item; with the switch off an OPEN one costs 0 but exists; absent days add up', () => {
    const rows = [absent('x', '2026-09-01', null, Status.EXCUSED), absent('o', '2026-09-02')];
    const off = absentItems(context({ absent_deduction_enabled: false }), {
      ...none,
      exceptions: rows,
    });
    expect(off).toMatchObject([{ attendance_exception_id: 'o', day_portion: 1 }]);
    expect(amounts(off)).toStrictEqual([0]);
  });
});

describe('unpaidLeaveItems', () => {
  const leave = (
    id: string,
    from: string,
    to: string,
    portion: number,
    patch: Partial<LeaveInput> = {},
  ): LeaveInput => ({
    id,
    status: LeaveStatus.APPROVED,
    is_paid: false,
    portion,
    from,
    to,
    ...patch,
  });
  const weekDays = (from: string, to: string, skipSunday = true) => {
    const shifts: ShiftInput[] = [];
    for (let date = from; date <= to; date = dayOf(Date.parse(`${date}T00:00:00Z`) + 86_400_000)) {
      if (skipSunday && new Date(`${date}T00:00:00Z`).getUTCDay() === 0) continue;
      shifts.push(shift(`s-${date}`, date));
    }
    return shifts;
  };
  const shifts = weekDays('2026-09-01', '2026-10-05');

  it('a full day 10,000 and a morning 5,000: 1.5 days', () => {
    const items = unpaidLeaveItems(context({}, shifts), {
      leaves: [
        leave('u', '2026-09-18', '2026-09-18', LeavePortion.FULL),
        leave('s', '2026-09-19', '2026-09-19', LeavePortion.MORNING),
      ],
      period: SEPTEMBER,
    });
    expect(amounts(items)).toStrictEqual([10_000, 5_000]);
    expect(items.map((item) => item.day_portion)).toStrictEqual([1, 0.5]);
    expect(
      items.every((item) => item.item_type === ItemType.UNPAID_LEAVE && item.leave_id !== null),
    ).toBe(true);
  });

  it('a range over a Sunday: 26 and 28 September only, 20,000', () => {
    const items = unpaidLeaveItems(context({}, shifts), {
      leaves: [leave('u', '2026-09-26', '2026-09-28', LeavePortion.FULL)],
      period: SEPTEMBER,
    });
    expect(items.map((item) => item.item_date)).toStrictEqual(['2026-09-26', '2026-09-28']);
    expect(amounts(items)).toStrictEqual([10_000, 10_000]);
  });

  it('across the period end: September has the 30th, October the 1st and 2nd', () => {
    const rows = [leave('u', '2026-09-30', '2026-10-02', LeavePortion.FULL)];
    expect(
      unpaidLeaveItems(context({}, shifts), { leaves: rows, period: SEPTEMBER }).map(
        (item) => item.item_date,
      ),
    ).toStrictEqual(['2026-09-30']);
    expect(
      unpaidLeaveItems(context({}, shifts), {
        leaves: rows,
        period: { from: '2026-10-01', to: '2026-10-31' },
      }).map((item) => item.item_date),
    ).toStrictEqual(['2026-10-01', '2026-10-02']);
  });

  it('paid, pending, rejected and cancelled leaves make no item; the switch off gives 0', () => {
    const rows = [
      leave('paid', '2026-09-08', '2026-09-08', LeavePortion.FULL, { is_paid: true }),
      leave('pending', '2026-09-22', '2026-09-22', LeavePortion.FULL, {
        status: LeaveStatus.PENDING,
      }),
      leave('rejected', '2026-09-23', '2026-09-23', LeavePortion.FULL, {
        status: LeaveStatus.REJECTED,
      }),
      leave('cancelled', '2026-09-24', '2026-09-24', LeavePortion.FULL, {
        status: LeaveStatus.CANCELLED,
      }),
    ];
    expect(
      unpaidLeaveItems(context({}, shifts), { leaves: rows, period: SEPTEMBER }),
    ).toStrictEqual([]);
    const off = unpaidLeaveItems(context({ unpaid_leave_deduction_enabled: false }, shifts), {
      leaves: [leave('u', '2026-09-18', '2026-09-18', LeavePortion.FULL)],
      period: SEPTEMBER,
    });
    expect(amounts(off)).toStrictEqual([0]);
  });
});

describe('lateToAbsent (owner RN4 = A)', () => {
  const lates = (rows: [string, string, number][], rules: Partial<AttendanceRules> = {}) =>
    lateItems(
      rows.map(([id, date, minutes]) =>
        exception(id, date, ExceptionType.LATE, Status.OPEN, minutes),
      ),
      SEPTEMBER,
      { ...RULES, ...rules },
    );
  const three: [string, string, number][] = [
    ['e1', '2026-09-03', 16],
    ['e2', '2026-09-10', 12],
    ['e3', '2026-09-17', 15],
  ];

  it('N = 3: three lates carry 0 and one LATE_TO_ABSENT dated the last late costs 10,000', () => {
    const out = lateToAbsent(
      context({ late_count_to_absent: 3 }),
      lates(three, { late_count_to_absent: 3 }),
    );
    expect(amounts(out.lates)).toStrictEqual([0, 0, 0]);
    expect(out.converted).toMatchObject([
      {
        item_type: ItemType.LATE_TO_ABSENT,
        item_date: '2026-09-17',
        day_portion: 1,
        attendance_exception_id: null,
        leave_id: null,
      },
    ]);
    expect(amounts(out.converted)).toStrictEqual([10_000]);
    expect(out.lates.reduce((sum, item) => sum + (item.minutes ?? 0), 0)).toBe(43);
  });

  it('a fourth late is deducted on its own: 2,000', () => {
    const rows = [...three, ['e4', '2026-09-24', 20] as [string, string, number]];
    const out = lateToAbsent(context({ late_count_to_absent: 3 }), lates(rows));
    expect(amounts(out.lates)).toStrictEqual([0, 0, 0, 2_000]);
    expect(out.converted).toHaveLength(1);
  });

  it('the absent switch off does not zero the converted day: 10,000, while a plain absent costs 0', () => {
    const off = context({ late_count_to_absent: 3, absent_deduction_enabled: false });
    const out = lateToAbsent(off, lates(three));
    expect(amounts(out.converted)).toStrictEqual([10_000]);
    const plain = absentItems(off, {
      exceptions: [exception('a', '2026-09-20', ExceptionType.ABSENT, Status.OPEN)],
      records: [],
      leaves: [],
      period: SEPTEMBER,
    });
    expect(amounts(plain)).toStrictEqual([0]);
  });

  it('an excused late is not counted: two lates, nothing converted, 1,600 + 1,500', () => {
    const rows = lateItems(
      [
        exception('e1', '2026-09-03', ExceptionType.LATE, Status.OPEN, 16),
        exception('e2', '2026-09-10', ExceptionType.LATE, Status.EXCUSED, 12),
        exception('e3', '2026-09-17', ExceptionType.LATE, Status.OPEN, 15),
      ],
      SEPTEMBER,
      RULES,
    );
    const out = lateToAbsent(context({ late_count_to_absent: 3 }), rows);
    expect(out.converted).toStrictEqual([]);
    expect(amounts(out.lates)).toStrictEqual([1_600, 1_500]);
  });

  it('N = 0 converts nothing; lates group by date, then exception id, whatever the input order', () => {
    expect(lateToAbsent(context(), lates(three)).converted).toStrictEqual([]);
    const shuffled = lates([
      three[2] as [string, string, number],
      three[0] as [string, string, number],
      three[1] as [string, string, number],
    ]);
    const out = lateToAbsent(context({ late_count_to_absent: 2 }), shuffled);
    expect(out.converted).toMatchObject([{ item_date: '2026-09-10' }]);
    expect(amounts(out.lates)).toStrictEqual([0, 0, 1_500]);
  });
});
