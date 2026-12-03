import { type Instant, toDate } from '@point/shared';

// The nearest free start times for a refused slot (owner SB2 ★ · P3-RULE-04 #6 · AD-CAL-05 · add-staff-booking
// design D1 / D4): up to `count` of the offered starts nearest to the requested time, earlier or later; at equal
// distance the earlier one wins; the answer is in time order. Pure. The caller passes the starts of one barber's
// one date, so "the same barber on the same date" holds by what it passes; fewer than `count` when the day has
// fewer, none when it has none.

export const NextFree = {
  nearest(starts: readonly Instant[], starts_at: Instant, count: number): Instant[] {
    const wanted = toDate(starts_at).getTime();
    const offered = starts
      .map((start) => ({ start, at: toDate(start).getTime() }))
      .sort((a, b) => a.at - b.at);
    const byDistance = [...offered].sort(
      (a, b) => Math.abs(a.at - wanted) - Math.abs(b.at - wanted) || a.at - b.at,
    );
    return byDistance
      .slice(0, Math.max(0, count))
      .sort((a, b) => a.at - b.at)
      .map((slot) => slot.start);
  },
} as const;
