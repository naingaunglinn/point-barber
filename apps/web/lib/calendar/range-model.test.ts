import { describe, expect, it } from 'vitest';

import { LeaveStatus, type LeaveBlock, type Shift } from '@point/shared';

import {
  BOOKINGS,
  B1,
  B3,
  BRANCHES,
  CAL_PEOPLE,
  PAID_LEAVE,
  variantOf,
} from '../../test/fixtures/calendar';
import { weekOf } from './week';
import { rangeModelOf } from './range-model';

// add-booking-calendar-views tasks 1.2 – 1.3 (tests first) — what the Week and the Barber view draw on the
// scenario rows: Ko Aung's week of 05/Oct/2026 at Point 3.0, and U Kyaw Zin across Point 1.0 and Point 3.0 as
// himself and as Ko Zaw read it (AD-CAL-06 · AD-CAL-03 · P1-RULE-05).

const at = (time: string, date: string) => `${date}T${time}:00+06:30`;
const shift = (
  employee: string,
  branch: string,
  date: string,
  from: string,
  to: string,
): Shift => ({
  id: `${employee}-${branch}-${date}-${from}`,
  employee_id: employee,
  branch_id: branch,
  shift_date: date,
  starts_at: at(from, date),
  ends_at: at(to, date),
  source: 1,
  updated_at: at('00:00', '2026-10-01'),
});
const BRANCH_LIST = [
  { id: B1, name_mm: 'ပွိုင့် ၁.၀', name_en: 'Point 1.0' },
  { id: B3, name_mm: 'ပွိုင့် ၃.၀', name_en: 'Point 3.0' },
];
const person = (id: string, code: string, name: string) => ({
  id,
  employee_code: code,
  display_name: name,
  photo_url: null,
});
const base = {
  interval: 15,
  locale: 'en',
  leaveTypes: [PAID_LEAVE],
  branches: BRANCH_LIST,
} as const;

describe('add-booking-calendar-views · the Week view — Ko Aung, 05 – 11 Oct 2026 at Point 3.0', () => {
  const dates = weekOf('2026-10-05');
  // The Monday variant 9:00 AM – 6:00 PM, the base shifts 9:00 AM – 9:00 PM Tuesday – Sunday.
  const shifts = dates.map((date, index) =>
    shift(CAL_PEOPLE.aung, B3, date, '09:00', index === 0 ? '18:00' : '21:00'),
  );
  const tuesday = variantOf(BOOKINGS.su, {
    id: '0199a3f2-0000-7000-800c-0000000000d1',
    starts_at: at('09:00', '2026-10-06'),
    ends_at: at('09:30', '2026-10-06'),
    block_starts_at: at('09:00', '2026-10-06'),
    block_ends_at: at('09:30', '2026-10-06'),
  });
  const leave: LeaveBlock = {
    leave_id: 'leave-1',
    employee_id: CAL_PEOPLE.aung,
    leave_type_id: PAID_LEAVE.id,
    start_at: at('09:00', '2026-10-07'),
    end_at: at('21:00', '2026-10-07'),
    status: LeaveStatus.APPROVED,
  };
  const model = rangeModelOf({
    ...base,
    dates,
    employeeId: CAL_PEOPLE.aung,
    person: person(CAL_PEOPLE.aung, 'E004', 'Ko Aung'),
    branchId: B3,
    shifts,
    leaves: [leave],
    items: [BOOKINGS.su, BOOKINGS.phyoHome, tuesday, BOOKINGS.phyoZin],
  });

  it('Scenario: seven columns Mon 05 … Sun 11 Oct over one axis 9:00 AM – 9:00 PM (48 rows at 15)', () => {
    expect(model.columns.map((column) => column.date)).toStrictEqual(dates);
    expect(new Set(model.columns.map((column) => column.key)).size).toBe(7);
    expect(model.axis).toMatchObject({ start: 540, end: 1260, rows: 48 });
  });

  it('Scenario: Monday has the 10:00 AM and 2:00 PM blocks, Tuesday the 9:00 AM block, Wednesday the leave', () => {
    const kinds = (index: number) =>
      model.columns[index]?.entries.map((entry) => `${entry.kind}:${entry.key}`);
    expect(kinds(0)).toStrictEqual([
      `booking:${BOOKINGS.su.id}`,
      `booking:${BOOKINGS.phyoHome.id}`,
    ]);
    expect(kinds(1)).toStrictEqual([`booking:${tuesday.id}`]);
    expect(kinds(2)).toStrictEqual(['leave:leave-1']);
    expect(model.columns[2]?.entries[0]).toMatchObject({ label: 'Paid leave', pending: false });
    expect(kinds(3)).toStrictEqual([]);
  });

  it('Scenario: a booking of another employee is not in Ko Aung’s week; hatching stays on', () => {
    const entries = model.columns.flatMap((column) => column.entries.map((entry) => entry.key));
    expect(entries).not.toContain(BOOKINGS.phyoZin.id);
    expect(model.columns[0]?.offShift).toBeUndefined();
    expect(model.columns[0]?.shiftSpans).toStrictEqual([{ start: 540, end: 1080 }]);
    expect(model.columns[0]?.shiftLabels).toBeUndefined();
  });

  it('Scenario: nothing at all in the week is the empty state', () => {
    const empty = rangeModelOf({
      ...base,
      dates,
      employeeId: CAL_PEOPLE.aung,
      person: null,
      branchId: B3,
      shifts: [],
      leaves: [],
      items: [],
    });
    expect(empty).toStrictEqual({ axis: null, columns: [] });
  });
});

describe('add-booking-calendar-views · the Barber view — U Kyaw Zin on 05/Oct/2026', () => {
  const zin = person(CAL_PEOPLE.zin, 'E001', 'U Kyaw Zin');
  const shifts = [
    shift(CAL_PEOPLE.zin, B1, '2026-10-05', '09:00', '11:00'),
    shift(CAL_PEOPLE.zin, B3, '2026-10-05', '12:00', '18:00'),
  ];
  const view = (items: Parameters<typeof rangeModelOf>[0]['items'], dates = ['2026-10-05']) =>
    rangeModelOf({
      ...base,
      dates,
      employeeId: CAL_PEOPLE.zin,
      person: zin,
      branchId: null,
      shifts,
      leaves: [],
      items,
    });

  it('Scenario: his own read — both blocks are bookings labelled with their branch, both shifts are labelled', () => {
    const model = view([BOOKINGS.zinB1Whole, BOOKINGS.phyoZin]);
    expect(model.columns).toHaveLength(1);
    const column = model.columns[0];
    expect(
      column?.entries.map((entry) => [entry.kind, 'branchName' in entry && entry.branchName]),
    ).toStrictEqual([
      ['booking', 'Point 1.0'],
      ['booking', 'Point 3.0'],
    ]);
    expect(column?.shiftLabels?.map((entry) => entry.label)).toStrictEqual([
      'Point 1.0',
      'Point 3.0',
    ]);
    expect(column?.offShift).toBe(false);
    expect(model.axis).toMatchObject({ start: 540, end: 1080 });
  });

  it('Scenario: Ko Zaw reads Point 3.0 redacted — an "At Point 3.0" away block; Point 1.0 stays whole', () => {
    const redactedB3 = {
      ...BOOKINGS.zinB1Redacted,
      branch_id: B3,
      block_starts_at: at('13:00', '2026-10-05'),
      block_ends_at: at('13:15', '2026-10-05'),
    };
    const model = view([BOOKINGS.zinB1Whole, redactedB3]);
    expect(
      model.columns[0]?.entries.map((entry) => [
        entry.kind,
        'branchName' in entry && entry.branchName,
      ]),
    ).toStrictEqual([
      ['booking', 'Point 1.0'],
      ['away', 'Point 3.0'],
    ]);
  });

  it('Scenario: his week has Monday only — seven columns, Tuesday – Sunday without a shift or a block', () => {
    const model = view([BOOKINGS.zinB1Whole, BOOKINGS.phyoZin], weekOf('2026-10-05'));
    expect(model.columns).toHaveLength(7);
    expect(model.columns.map((column) => column.entries.length)).toStrictEqual([
      2, 0, 0, 0, 0, 0, 0,
    ]);
    expect(model.columns.map((column) => column.shiftSpans.length)).toStrictEqual([
      2, 0, 0, 0, 0, 0, 0,
    ]);
  });
});
