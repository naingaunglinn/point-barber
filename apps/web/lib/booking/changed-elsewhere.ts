import { useSyncExternalStore } from 'react';

// An outside change to the booking an open drawer shows (AD-RT-02 · add-booking-calendar-views design D7): the
// calendar, which hears the realtime event, calls `announceChangedElsewhere(booking_id)` (the banner names nobody, so the actor is not passed on); the booking
// detail of that booking reads `useChangedElsewhere(id)` — a count that grows with each outside change — and either
// shows the "Updated just now — Reload" banner (a form with unsaved input) or loads the booking again. The drawer
// is mounted by the signed-in area, not by the calendar, so the two meet here and not through props.

const counts = new Map<string, number>();
const listeners = new Set<() => void>();

export function announceChangedElsewhere(bookingId: string): void {
  counts.set(bookingId, (counts.get(bookingId) ?? 0) + 1);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** How many outside changes of the booking this page has heard; 0 before the first. */
export function useChangedElsewhere(bookingId: string): number {
  return useSyncExternalStore(
    subscribe,
    () => counts.get(bookingId) ?? 0,
    () => 0,
  );
}

/** For tests: forgets every count. */
export function resetChangedElsewhere(): void {
  counts.clear();
}
