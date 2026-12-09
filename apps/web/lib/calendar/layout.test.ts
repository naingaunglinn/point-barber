import { describe, expect, it } from 'vitest';

import {
  type Span,
  axisOf,
  blockSpan,
  clipToAxis,
  columnsOf,
  hourMarks,
  lanesOf,
  minuteOf,
  offShiftSpans,
  rowsOf,
  shiftSpan,
  timeLabel,
} from './layout';

// add-booking-calendar tasks 3.2 and 3.3 (tests first) — the axis maths (owner CAL-1 · AD-CAL-01 · design D5), the
// columns (owner CAL-2 · D-BKG-19) and the lanes of overlapping items, on the calendar scenario rows.

const AM = (h: number, m = 0) => h * 60 + m;
const PM = (h: number, m = 0) => (h + 12) * 60 + m;

describe('add-booking-calendar · minuteOf', () => {
  it('reads the Myanmar digits of a wire instant from midnight of the date on screen', () => {
    expect(minuteOf('2026-10-05T10:45:00+06:30', '2026-10-05')).toBe(AM(10, 45));
    expect(minuteOf('2026-10-06T00:00:00+06:30', '2026-10-05')).toBe(1_440);
    expect(minuteOf('2026-10-05T10:00:00+06:30', '2026-10-06')).toBe(AM(10) - 1_440);
    expect(minuteOf('2026-11-01T00:30:00+06:30', '2026-10-31')).toBe(1_470);
  });

  it('refuses text that is not a wire instant', () => {
    expect(() => minuteOf('05/Oct/2026', '2026-10-05')).toThrow(RangeError);
  });

  it('the spans of a shift and a block use the same reading', () => {
    expect(
      shiftSpan(
        { starts_at: '2026-10-05T09:00:00+06:30', ends_at: '2026-10-05T18:00:00+06:30' },
        '2026-10-05',
      ),
    ).toStrictEqual({ start: AM(9), end: PM(6) });
    expect(
      blockSpan(
        {
          block_starts_at: '2026-10-05T13:30:00+06:30',
          block_ends_at: '2026-10-05T15:00:00+06:30',
        },
        '2026-10-05',
      ),
    ).toStrictEqual({ start: PM(1, 30), end: PM(3) });
  });
});

describe('add-booking-calendar · axisOf — the time axis (owner CAL-1)', () => {
  const monday: Span[] = [
    { start: AM(9), end: PM(6) }, // Ko Aung
    { start: PM(0), end: PM(9) }, // Ko Min
    { start: AM(12), end: PM(6) }, // U Kyaw Zin
    { start: AM(10), end: AM(10, 30) }, // his B1 block
  ];

  it('Scenario: Monday at Point 3.0 — 9:00 AM – 9:00 PM, 48 rows at 15 minutes', () => {
    expect(axisOf(monday, 15)).toStrictEqual({ start: AM(9), end: PM(9), interval: 15, rows: 48 });
  });

  it('Scenario: Another interval — 24 rows at 30 minutes', () => {
    expect(axisOf([{ start: AM(9), end: PM(9) }], 30)).toMatchObject({ rows: 24 });
  });

  it('widens 9:30 AM – 8:40 PM to the whole hours 9:00 AM – 9:00 PM', () => {
    expect(axisOf([{ start: AM(9, 30), end: PM(8, 40) }], 15)).toMatchObject({
      start: AM(9),
      end: PM(9),
    });
  });

  it('an empty day has no axis; a zero interval has none either', () => {
    expect(axisOf([], 15)).toBeNull();
    expect(axisOf(monday, 0)).toBeNull();
  });

  it('a booking before the first shift pulls the axis start to its hour', () => {
    expect(axisOf([...monday, { start: AM(7, 45), end: AM(8, 15) }], 15)).toMatchObject({
      start: AM(7),
    });
  });

  it('a leave block ending at 00:00 is clipped to the axis end 9:00 PM', () => {
    const axis = axisOf(monday, 15);
    if (axis === null) throw new Error('no axis');
    expect(clipToAxis({ start: PM(1), end: 1_440 }, axis)).toStrictEqual({
      start: PM(1),
      end: PM(9),
    });
    expect(clipToAxis({ start: 0, end: AM(8) }, axis)).toBeNull();
    expect(clipToAxis({ start: PM(9), end: PM(10) }, axis)).toBeNull();
  });

  it('positions a span in fractional rows below the axis start and lists the hour marks', () => {
    const axis = axisOf(monday, 15);
    if (axis === null) throw new Error('no axis');
    expect(rowsOf({ start: AM(10), end: AM(10, 45) }, axis)).toStrictEqual({ row: 4, rows: 3 });
    expect(rowsOf({ start: AM(10, 5), end: AM(10, 20) }, axis)).toStrictEqual({
      row: 4 + 1 / 3,
      rows: 1,
    });
    expect(hourMarks(axis)).toHaveLength(12);
    expect(hourMarks(axis)[0]).toBe(AM(9));
  });
});

const person = (id: string, employee_code: string, display_name = id) => ({
  id,
  employee_code,
  display_name,
  photo_url: null,
});
const shift = (employee_id: string, branch_id = 'B3', shift_date = '2026-10-05') => ({
  id: `s-${employee_id}`,
  employee_id,
  branch_id,
  shift_date,
  starts_at: `${shift_date}T09:00:00+06:30`,
  ends_at: `${shift_date}T18:00:00+06:30`,
  source: 1 as const,
  updated_at: '2026-10-01T00:00:00+06:30',
});
const PEOPLE = [
  person('ko-min', 'E005', 'Ko Min'),
  person('ma-hnin', 'E002', 'Ma Hnin'),
  person('ko-aung', 'E004', 'Ko Aung'),
  person('u-zin', 'E001', 'U Kyaw Zin'),
];

describe('add-booking-calendar · columnsOf — the columns (owner CAL-2 · D-BKG-19)', () => {
  it('Scenario: Monday at Point 3.0 — U Kyaw Zin, Ko Aung, Ko Min by employee code, none for Ma Hnin', () => {
    const columns = columnsOf({
      branchId: 'B3',
      date: '2026-10-05',
      shifts: [shift('ko-min'), shift('ko-aung'), shift('u-zin'), shift('ko-htet', 'B1')],
      items: [{ booked_employee_id: 'u-zin' }],
      people: PEOPLE,
    });
    expect(columns.map((column) => [column.code, column.display_name])).toStrictEqual([
      ['E001', 'U Kyaw Zin'],
      ['E004', 'Ko Aung'],
      ['E005', 'Ko Min'],
    ]);
  });

  it('Scenario: A booking without a shift keeps its column — Ma Hnin sits between U Kyaw Zin and Ko Aung', () => {
    const columns = columnsOf({
      branchId: 'B3',
      date: '2026-10-05',
      shifts: [shift('ko-min'), shift('ko-aung'), shift('u-zin')],
      items: [{ booked_employee_id: 'ma-hnin' }],
      people: PEOPLE,
    });
    expect(columns.map((column) => column.code)).toStrictEqual(['E001', 'E002', 'E004', 'E005']);
  });

  it('a shift of another date, or one item per employee twice, adds one column only', () => {
    const columns = columnsOf({
      branchId: 'B3',
      date: '2026-10-05',
      shifts: [shift('ko-aung'), shift('ko-min', 'B3', '2026-10-06')],
      items: [{ booked_employee_id: 'ko-aung' }, { booked_employee_id: 'ko-aung' }],
      people: PEOPLE,
    });
    expect(columns.map((column) => column.employee_id)).toStrictEqual(['ko-aung']);
  });

  it('an id the picker does not list is a column placed last, flagged unassigned', () => {
    const columns = columnsOf({
      branchId: 'B3',
      date: '2026-10-05',
      shifts: [shift('ko-aung')],
      items: [{ booked_employee_id: 'gone-b' }, { booked_employee_id: 'gone-a' }],
      people: PEOPLE,
    });
    expect(columns.map((column) => [column.employee_id, column.unassigned])).toStrictEqual([
      ['ko-aung', false],
      ['gone-a', true],
      ['gone-b', true],
    ]);
    expect(columns[1]).toMatchObject({ code: null, display_name: null });
  });

  it('no shift and no item — no column', () => {
    expect(
      columnsOf({ branchId: 'B2', date: '2026-10-05', shifts: [], items: [], people: PEOPLE }),
    ).toStrictEqual([]);
  });
});

describe('add-booking-calendar · lanesOf — items that overlap inside one column', () => {
  const at = (name: string, start: number, end: number) => ({ name, start, end });

  it('items that overlap nothing keep the whole width', () => {
    const placed = lanesOf([
      at('a', AM(10), AM(11)),
      at('b', AM(11), AM(12)),
      at('c', PM(2), PM(3)),
    ]);
    expect(placed.map((p) => [p.item.name, p.lane, p.lanes])).toStrictEqual([
      ['a', 0, 1],
      ['b', 0, 1],
      ['c', 0, 1],
    ]);
  });

  it('Scenario: a COMPLETED booking beside a BOOKED one — two lanes side by side', () => {
    const placed = lanesOf([at('booked', AM(10, 15), AM(11)), at('completed', AM(10), AM(10, 30))]);
    expect(placed.map((p) => [p.item.name, p.lane, p.lanes])).toStrictEqual([
      ['completed', 0, 2],
      ['booked', 1, 2],
    ]);
  });

  it('Scenario: a leave over a booking and a third item — the lanes of a cluster are its widest overlap', () => {
    const placed = lanesOf([
      at('leave', PM(1), PM(9)),
      at('booking', PM(2), PM(3)),
      at('late', PM(3), PM(4)),
      at('after', PM(10), PM(11)),
    ]);
    expect(placed.map((p) => [p.item.name, p.lane, p.lanes])).toStrictEqual([
      ['leave', 0, 2],
      ['booking', 1, 2],
      ['late', 1, 2],
      ['after', 0, 1],
    ]);
  });

  it('a lane is reused once its item has ended', () => {
    const placed = lanesOf([
      at('a', AM(9), AM(12)),
      at('b', AM(9), AM(10)),
      at('c', AM(10), AM(11)),
    ]);
    expect(placed.map((p) => [p.item.name, p.lane])).toStrictEqual([
      ['b', 0],
      ['a', 1],
      ['c', 0],
    ]);
  });
});

describe('add-booking-calendar · offShiftSpans and timeLabel', () => {
  const axis = { start: AM(9), end: PM(9), interval: 15, rows: 48 };

  it('Scenario: Off-shift time on Monday — Ko Aung 6:00 – 9:00 PM, Ko Min 9:00 AM – 12:00 PM, U Kyaw Zin both ends', () => {
    expect(offShiftSpans([{ start: AM(9), end: PM(6) }], axis)).toStrictEqual([
      { start: PM(6), end: PM(9) },
    ]);
    expect(offShiftSpans([{ start: AM(12), end: PM(9) }], axis)).toStrictEqual([
      { start: AM(9), end: AM(12) },
    ]);
    expect(offShiftSpans([{ start: AM(12), end: PM(6) }], axis)).toStrictEqual([
      { start: AM(9), end: AM(12) },
      { start: PM(6), end: PM(9) },
    ]);
  });

  it('a column without a shift is hatched whole; touching shifts leave no gap; a split shift leaves one', () => {
    expect(offShiftSpans([], axis)).toStrictEqual([{ start: AM(9), end: PM(9) }]);
    expect(
      offShiftSpans(
        [
          { start: AM(9), end: AM(14) },
          { start: AM(14), end: PM(9) },
        ],
        axis,
      ),
    ).toStrictEqual([]);
    expect(
      offShiftSpans(
        [
          { start: AM(9), end: AM(11) },
          { start: AM(12), end: PM(9) },
        ],
        axis,
      ),
    ).toStrictEqual([{ start: AM(11), end: AM(12) }]);
  });

  it('a shift outside the axis changes nothing; a shift of another day span is clipped', () => {
    expect(offShiftSpans([{ start: AM(5), end: AM(8) }], axis)).toStrictEqual([
      { start: AM(9), end: PM(9) },
    ]);
    expect(offShiftSpans([{ start: AM(8), end: PM(10) }], axis)).toStrictEqual([]);
  });

  it('timeLabel is the HH:MM of a minute, wrapping past midnight', () => {
    expect(timeLabel(AM(9))).toBe('09:00');
    expect(timeLabel(PM(9, 5))).toBe('21:05');
    expect(timeLabel(1_440)).toBe('00:00');
  });
});
