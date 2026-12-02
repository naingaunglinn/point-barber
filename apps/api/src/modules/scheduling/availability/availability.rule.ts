import { type BusinessDate, mmtInstant, plusDays } from '@point/shared';

// The availability rule — pure interval arithmetic (add-availability-lookup design D6 · CG-TEST-02 ·
// CG-TIME-04 · D-BKG-04 · D-BKG-07 · D-BKG-23 · D-SCH-03 · D-SVC-07 · P2-RULE-10). It imports only
// `@point/shared`: instants are epoch milliseconds, every interval is half-open `[start, end)`, and the
// day starts at 00:00 Myanmar Time — never a local `Date` getter, so the answer is the same in any
// zone. The function that loads the rows and calls these helpers is `Availability` (a later part).

export const MS_PER_MINUTE = 60_000;

/** `[start, end)` in epoch milliseconds (the shape of `LeaveInterval`). */
export interface Interval {
  readonly start: number;
  readonly end: number;
}

/** The lengths of one request for one candidate, in minutes (P2-RULE-10 step 2 · design D5). */
export interface Lengths {
  readonly travel: number;
  readonly duration: number;
  readonly buffer: number;
}

/** What a start occupies the barber: `travel + duration + buffer + travel` (P3-RULE-05). */
export const blockMinutes = (lengths: Lengths): number =>
  lengths.travel + lengths.duration + lengths.buffer + lengths.travel;

const at = (date: BusinessDate, time: string): number => Date.parse(mmtInstant(date, time));

/** Touching or overlapping intervals become one; empty ones are dropped; the result is in time order. */
export function mergeTouching(intervals: readonly Interval[]): Interval[] {
  const ordered = intervals
    .filter((interval) => interval.end > interval.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: Interval[] = [];
  for (const interval of ordered) {
    const last = merged.at(-1);
    if (last !== undefined && interval.start <= last.end) {
      merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, interval.end) };
    } else {
      merged.push(interval);
    }
  }
  return merged;
}

/**
 * `free` minus `busy`, half-open: a busy interval that only touches a free one leaves it whole
 * (a new block may touch a booked block — D-BKG-08). `free` is expected merged, as `mergeTouching` gives it.
 */
export function subtract(free: readonly Interval[], busy: readonly Interval[]): Interval[] {
  const blocked = mergeTouching(busy);
  const remaining: Interval[] = [];
  for (const interval of free) {
    let from = interval.start;
    for (const block of blocked) {
      if (block.end <= from) continue;
      if (block.start >= interval.end) break;
      if (block.start > from) remaining.push({ start: from, end: block.start });
      from = Math.max(from, block.end);
    }
    if (from < interval.end) remaining.push({ start: from, end: interval.end });
  }
  return remaining;
}

export interface GridInput {
  readonly date: BusinessDate;
  /** `booking.slot_interval_minutes`: 5, 10, 15 or 30. */
  readonly interval: number;
  readonly free: readonly Interval[];
  readonly lengths: Lengths;
  /** The one clock reading of the call (epoch ms); a start must lie strictly after it (D-BKG-23). */
  readonly now: number;
}

/**
 * Every start `s` of `date` — a multiple of `interval` minutes from 00:00 MMT — whose whole block fits one
 * free interval: `s − travel ≥ start` and `s + duration + buffer + travel ≤ end`, with `s > now`
 * (D-BKG-07 · D-BKG-04). A start never lies on the next date. In time order.
 */
export function gridStarts({ date, interval, free, lengths, now }: GridInput): number[] {
  const step = interval * MS_PER_MINUTE;
  const midnight = at(date, '00:00');
  const nextMidnight = at(plusDays(date, 1), '00:00');
  const before = lengths.travel * MS_PER_MINUTE;
  const after = (lengths.duration + lengths.buffer + lengths.travel) * MS_PER_MINUTE;
  const starts: number[] = [];
  for (const slot of free) {
    const earliest = Math.max(slot.start + before, now + 1, midnight);
    for (
      let start = midnight + Math.ceil((earliest - midnight) / step) * step;
      start + after <= slot.end && start < nextMidnight;
      start += step
    ) {
      starts.push(start);
    }
  }
  return starts;
}

/**
 * The time an in-progress visit keeps its barber busy (P2-RULE-10 step 3): from `started_at` to its planned
 * end, or to `now` when it runs late; with no planned minutes (a walk-in without a service line yet) to
 * `now + interval`.
 */
export function visitBusy(
  visit: { readonly started_at: number; readonly planned_minutes: number | null },
  now: number,
  interval: number,
): Interval {
  const planned =
    visit.planned_minutes === null
      ? now + interval * MS_PER_MINUTE
      : visit.started_at + visit.planned_minutes * MS_PER_MINUTE;
  return { start: visit.started_at, end: Math.max(now, planned) };
}

export interface FreeStartsInput extends Omit<GridInput, 'free'> {
  /** The candidate's shifts at the request's branch on `date`. */
  readonly shifts: readonly Interval[];
  /** Bookings, leave and visits of the candidate, at any branch. */
  readonly busy: readonly Interval[];
}

/** `gridStarts(subtract(mergeTouching(shifts), busy))` — the starts one candidate is offered on a date. */
export function freeStarts({ shifts, busy, ...grid }: FreeStartsInput): number[] {
  return gridStarts({ ...grid, free: subtract(mergeTouching(shifts), busy) });
}

export interface CandidateStarts {
  readonly employee_id: string;
  /** The starts of this candidate, each checked with the candidate's own lengths (owner AV1). */
  readonly starts: readonly number[];
}

export interface UnionStart {
  readonly start: number;
  readonly employee_ids: string[];
}

/**
 * The starts offered to any barber (D-BKG-05): one entry per start, in time order, listing every candidate
 * free for it in the order the candidates were given (the picker order — proposal reading 9).
 */
export function unionStarts(candidates: readonly CandidateStarts[]): UnionStart[] {
  const byStart = new Map<number, string[]>();
  for (const candidate of candidates) {
    for (const start of candidate.starts) {
      const ids = byStart.get(start);
      if (ids === undefined) byStart.set(start, [candidate.employee_id]);
      else if (!ids.includes(candidate.employee_id)) ids.push(candidate.employee_id);
    }
  }
  return [...byStart.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, employee_ids]) => ({ start, employee_ids }));
}

export interface StartTimes {
  readonly starts_at: number;
  readonly ends_at: number;
  readonly block_starts_at: number;
  readonly block_ends_at: number;
}

/**
 * The times of one start under one set of lengths — the branch lengths for any barber, the barber's own
 * for one (owner AV1): `ends_at = s + duration`, `block_starts_at = s − travel`,
 * `block_ends_at = ends_at + buffer + travel`.
 */
export function startTimes(start: number, lengths: Lengths): StartTimes {
  const ends = start + lengths.duration * MS_PER_MINUTE;
  return {
    starts_at: start,
    ends_at: ends,
    block_starts_at: start - lengths.travel * MS_PER_MINUTE,
    block_ends_at: ends + (lengths.buffer + lengths.travel) * MS_PER_MINUTE,
  };
}

/** One date of the strip: closed by a branch closure, with the starts offered on it. */
export interface DayStarts {
  readonly date: BusinessDate;
  readonly closed: boolean;
  readonly starts: readonly number[];
}

export type DayState = 'available' | 'full' | 'closed';

/** `closed` for a closure, `available` with at least one start, else `full` (P2.AVL.01). */
export function dayState(day: DayStarts): DayState {
  if (day.closed) return 'closed';
  return day.starts.length > 0 ? 'available' : 'full';
}

/** The earliest start of a date of the strip, or null (`first_slot_at`). */
export function firstSlotAt(day: DayStarts): number | null {
  return day.closed ? null : (day.starts[0] ?? null);
}

/**
 * The earliest offered start on a date from `from` on, closed dates skipped (proposal reading 7): the strip
 * passes its `from`, a slot list with no start passes the day after its date. Null when there is none.
 */
export function nextAvailableAt(days: readonly DayStarts[], from: BusinessDate): number | null {
  let earliest: number | null = null;
  for (const day of days) {
    if (day.date < from || day.closed) continue;
    for (const start of day.starts) {
      if (earliest === null || start < earliest) earliest = start;
    }
  }
  return earliest;
}
