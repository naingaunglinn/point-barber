import type { PublicClosure, PublicHoursRow } from '../schemas/public-site.js';
import { businessDateOf, isoWeekdayOf, plusDays } from '../time/business-date.js';
import type { Instant } from '../time/instant.js';
import { mmtTimeOfDay } from '../time/mmt-instant.js';

// "Open now" of a branch (FE-BR-02 · FE-CMP-07 · FE-HOME-02 · P8-RULE-13 · owner PS6 ★ · add-public-website-pages
// design D8): computed in Myanmar Time from the branch's hours and closures and the instant the caller supplies —
// the API returns no status string, so a cached page is never stale. Pure: the caller owns the clock
// (the browser's `useMmtNow`, a fixed instant in a test).

/** How many days ahead the next opening is looked for (a closure can cover a whole week). */
export const NEXT_OPENING_DAYS = 14;

/** When the branch opens again, as a word for the status line: today, tomorrow, or an ISO weekday 1 – 7. */
export type OpensDay = 'today' | 'tomorrow' | number;

export type OpenStatus =
  /** Open now; `closesAt` is the wire time of day `HH:mm`. */
  | { readonly kind: 'open'; readonly closesAt: string }
  /** Closed now; the next opening is `opensAt` (`HH:mm`) on `opensDay`, absent when it never opens in the window. */
  | {
      readonly kind: 'closed';
      readonly opensAt?: string;
      readonly opensDay?: OpensDay;
    }
  /** A closure covers today. */
  | {
      readonly kind: 'closed_today';
      readonly notice: { readonly mm: string; readonly en: string | null };
    }
  /** No hours are set — no status is shown. */
  | { readonly kind: 'unknown' };

export interface OpenStatusInput {
  readonly hours: readonly PublicHoursRow[];
  readonly closures: readonly PublicClosure[];
  /** The supplied instant; its Myanmar day and time are read, never the device's zone. */
  readonly now: Instant | Date;
}

function closureOn(closures: readonly PublicClosure[], day: string): PublicClosure | undefined {
  return closures.find((closure) => closure.start_date <= day && day <= closure.end_date);
}

/** The opening time of an ISO weekday, or undefined when the branch is closed that day. */
function openingOf(hours: readonly PublicHoursRow[], weekday: number) {
  const row = hours.find((candidate) => candidate.day_of_week === weekday);
  if (row === undefined || row.is_closed || row.opens_at === null || row.closes_at === null) {
    return undefined;
  }
  return { opensAt: row.opens_at, closesAt: row.closes_at };
}

export function openStatus({ hours, closures, now }: OpenStatusInput): OpenStatus {
  if (hours.length === 0) return { kind: 'unknown' };
  const today = businessDateOf(now);
  const closure = closureOn(closures, today);
  if (closure !== undefined) {
    return { kind: 'closed_today', notice: { mm: closure.notice_mm, en: closure.notice_en } };
  }

  const time = mmtTimeOfDay(now);
  const todays = openingOf(hours, isoWeekdayOf(today));
  if (todays !== undefined) {
    if (time >= todays.opensAt && time < todays.closesAt) {
      return { kind: 'open', closesAt: todays.closesAt };
    }
    if (time < todays.opensAt)
      return { kind: 'closed', opensAt: todays.opensAt, opensDay: 'today' };
  }

  for (let ahead = 1; ahead <= NEXT_OPENING_DAYS; ahead += 1) {
    const day = plusDays(today, ahead);
    if (closureOn(closures, day) !== undefined) continue;
    const opening = openingOf(hours, isoWeekdayOf(day));
    if (opening !== undefined) {
      return {
        kind: 'closed',
        opensAt: opening.opensAt,
        opensDay: ahead === 1 ? 'tomorrow' : isoWeekdayOf(day),
      };
    }
  }
  return { kind: 'closed' };
}
