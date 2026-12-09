import type { BusinessDate, CalendarBookingDto, EmployeePickDto, Shift } from '@point/shared';

// The layout maths of the calendar (add-booking-calendar design D5 · owner CAL-1 / CAL-2 · AD-CAL-01 · D-BKG-19):
// pure functions of the feed and the roster, so the Day view of this change and the Week and Barber views of #86
// share them. Times are minutes from midnight of the date on screen: the wire instants carry the Myanmar offset
// (API-DATA-03), so the digits of an instant are already Myanmar time and nothing here uses a zone.

const INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/;
const MINUTES_PER_DAY = 1_440;
const MINUTES_PER_HOUR = 60;
const MS_PER_DAY = 86_400_000;

/** A half-open time range, in minutes from midnight of the date on screen (an end past 1,440 is the next day). */
export interface Span {
  readonly start: number;
  readonly end: number;
}

/**
 * Minutes from midnight of `date` to the Myanmar instant `iso` (`2026-10-05T10:45:00+06:30` → 645 for
 * 2026-10-05; the same instant read for 2026-10-04 is 645 + 1,440). Throws on text that is not a wire instant.
 */
export function minuteOf(iso: string, date: BusinessDate): number {
  const at = INSTANT.exec(iso);
  const day = INSTANT.exec(`${date}T00:00`);
  if (at === null || day === null)
    throw new RangeError(`Not a wire instant or business date: ${iso} / ${date}`);
  const [, y, mo, d, h, mi] = at.map(Number);
  const [, dy, dmo, dd] = day.map(Number);
  const days =
    (Date.UTC(y ?? 0, (mo ?? 1) - 1, d) - Date.UTC(dy ?? 0, (dmo ?? 1) - 1, dd)) / MS_PER_DAY;
  return days * MINUTES_PER_DAY + (h ?? 0) * MINUTES_PER_HOUR + (mi ?? 0);
}

/** The Myanmar date of a wire instant. */
export const dateOf = (iso: string): BusinessDate => iso.slice(0, 10);

/** The drawn extent of a shift on `date`. */
export const shiftSpan = (
  shift: Pick<Shift, 'starts_at' | 'ends_at'>,
  date: BusinessDate,
): Span => ({
  start: minuteOf(shift.starts_at, date),
  end: minuteOf(shift.ends_at, date),
});

/** The block of a booking (the travel and buffer included; all an "At branch" block has) on `date`. */
export const blockSpan = (
  item: Pick<CalendarBookingDto, 'block_starts_at' | 'block_ends_at'>,
  date: BusinessDate,
): Span => ({
  start: minuteOf(item.block_starts_at, date),
  end: minuteOf(item.block_ends_at, date),
});

export interface Axis {
  /** Minutes from midnight of the first row (a whole hour). */
  readonly start: number;
  /** Minutes from midnight of the end of the last row (a whole hour). */
  readonly end: number;
  /** Minutes per row — `booking.slot_interval_minutes`. */
  readonly interval: number;
  readonly rows: number;
}

const floorHour = (minute: number): number =>
  Math.floor(minute / MINUTES_PER_HOUR) * MINUTES_PER_HOUR;
const ceilHour = (minute: number): number =>
  Math.ceil(minute / MINUTES_PER_HOUR) * MINUTES_PER_HOUR;

/**
 * The time axis (owner CAL-1 ★): from the earliest start to the latest end of the shifts and the booking blocks
 * drawn, widened to whole hours; one row per `interval` minutes. No span, no axis — the day is empty.
 * A caller reading several dates (the Week view of #86) passes every date's spans reduced to minutes of day.
 */
export function axisOf(spans: readonly Span[], interval: number): Axis | null {
  if (spans.length === 0 || interval <= 0) return null;
  const start = floorHour(Math.min(...spans.map((span) => span.start)));
  const end = ceilHour(Math.max(...spans.map((span) => span.end)));
  return { start, end, interval, rows: Math.ceil((end - start) / interval) };
}

/** The part of a span that lies on the axis — a leave block ending at midnight stops at the axis end; null if none. */
export function clipToAxis(span: Span, axis: Axis): Span | null {
  const start = Math.max(span.start, axis.start);
  const end = Math.min(span.end, axis.end);
  return end > start ? { start, end } : null;
}

/** The position of a span as fractional rows: `row` rows below the axis start, `rows` rows tall. */
export function rowsOf(span: Span, axis: Axis): { readonly row: number; readonly rows: number } {
  return {
    row: (span.start - axis.start) / axis.interval,
    rows: (span.end - span.start) / axis.interval,
  };
}

/** `9:00 AM`-style hour marks of the axis: the minutes of each whole hour from the start to before the end. */
export function hourMarks(axis: Axis): number[] {
  const marks: number[] = [];
  for (let minute = axis.start; minute < axis.end; minute += MINUTES_PER_HOUR) marks.push(minute);
  return marks;
}

export interface DayColumn {
  readonly employee_id: string;
  /** Null for an employee the picker no longer lists. */
  readonly code: string | null;
  readonly display_name: string | null;
  readonly photo_url: string | null;
  /** The assignment ended but a booking remains (a D-BKG-19 conflict): headed `calendar.column.unassigned`. */
  readonly unassigned: boolean;
}

/**
 * The columns of the Day view (owner CAL-2 ★ · D-BKG-19): the employees with a shift at the branch on the date
 * plus the booked employees of the items drawn, by `employee_code`; an id the picker does not list is still a
 * column, placed last.
 */
export function columnsOf(input: {
  readonly branchId: string;
  readonly date: BusinessDate;
  readonly shifts: readonly Shift[];
  readonly items: readonly Pick<CalendarBookingDto, 'booked_employee_id'>[];
  readonly people: readonly Pick<
    EmployeePickDto,
    'id' | 'employee_code' | 'display_name' | 'photo_url'
  >[];
}): DayColumn[] {
  const ids = new Set<string>([
    ...input.shifts
      .filter((shift) => shift.branch_id === input.branchId && shift.shift_date === input.date)
      .map((shift) => shift.employee_id),
    ...input.items.map((item) => item.booked_employee_id),
  ]);
  const listed = input.people
    .filter((person) => ids.has(person.id))
    .sort((a, b) => a.employee_code.localeCompare(b.employee_code))
    .map((person): DayColumn => ({
      employee_id: person.id,
      code: person.employee_code,
      display_name: person.display_name,
      photo_url: person.photo_url,
      unassigned: false,
    }));
  const known = new Set(listed.map((column) => column.employee_id));
  const missing = [...ids]
    .filter((id) => !known.has(id))
    .sort()
    .map((id): DayColumn => ({
      employee_id: id,
      code: null,
      display_name: null,
      photo_url: null,
      unassigned: true,
    }));
  return [...listed, ...missing];
}

export interface Placed<T> {
  readonly item: T;
  /** The side-by-side lane of the item, from 0. */
  readonly lane: number;
  /** How many lanes the item's cluster of overlapping items has. */
  readonly lanes: number;
}

/**
 * Lanes for items that overlap inside one column (a COMPLETED or CANCELLED booking beside a new one — the DB
 * EXCLUDE covers statuses 1 / 2 only; a leave over a booking — D-BKG-19): greedy by start time; items that
 * overlap nothing keep the whole width (lanes = 1).
 */
export function lanesOf<T extends Span>(items: readonly T[]): Placed<T>[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end);
  const placed: { item: T; lane: number; cluster: number }[] = [];
  const clusterLanes: number[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = Number.NEGATIVE_INFINITY;
  for (const item of sorted) {
    const startsCluster = item.start >= clusterEnd;
    if (startsCluster) {
      laneEnds = [];
      clusterLanes.push(0);
    }
    const cluster = clusterLanes.length - 1;
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    clusterLanes[cluster] = Math.max(clusterLanes[cluster] ?? 0, laneEnds.length);
    clusterEnd = startsCluster ? item.end : Math.max(clusterEnd, item.end);
    placed.push({ item, lane, cluster });
  }
  return placed.map(({ item, lane, cluster }) => ({
    item,
    lane,
    lanes: clusterLanes[cluster] ?? 1,
  }));
}

/** `HH:MM` of a minute from midnight (a wire time of day for the shared `formatTime`); past midnight wraps. */
export function timeLabel(minute: number): string {
  const wrapped = ((minute % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = String(Math.floor(wrapped / MINUTES_PER_HOUR)).padStart(2, '0');
  const minutes = String(wrapped % MINUTES_PER_HOUR).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * The time of the axis outside every shift span — hatched as off shift (AD-CAL-01). Overlapping or touching
 * shifts count as one; with no shift the whole axis is off shift (an employee kept in the view by a booking).
 */
export function offShiftSpans(shifts: readonly Span[], axis: Axis): Span[] {
  const covered = shifts
    .map((shift) => clipToAxis(shift, axis))
    .filter((span): span is Span => span !== null)
    .sort((a, b) => a.start - b.start);
  const gaps: Span[] = [];
  let cursor = axis.start;
  for (const span of covered) {
    if (span.start > cursor) gaps.push({ start: cursor, end: span.start });
    cursor = Math.max(cursor, span.end);
  }
  if (cursor < axis.end) gaps.push({ start: cursor, end: axis.end });
  return gaps;
}
