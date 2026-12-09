'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

// The highlight of a change somebody else made (AD-RT-02 · add-booking-calendar-views design D6): a store of booking
// ids that stay marked for 2,000 ms. The screen owns the store and gives the marked ids to the blocks and the list
// rows through a context, so they need no props; each id's timer is restarted by a newer event for it.

export const HIGHLIGHT_MS = 2_000;

const NONE: ReadonlySet<string> = new Set();
const HighlightContext = createContext<ReadonlySet<string>>(NONE);

export const HighlightProvider = HighlightContext.Provider;

/** True while the booking is marked — `BookingBlock` and the list rows draw `bg-accent` then. */
export function useHighlighted(bookingId: string): boolean {
  return useContext(HighlightContext).has(bookingId);
}

/** The marked ids and the way to mark one; the timers end with the component. */
export function useHighlight(): {
  readonly marked: ReadonlySet<string>;
  readonly mark: (bookingId: string) => void;
} {
  const [marked, setMarked] = useState<ReadonlySet<string>>(NONE);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const live = timers.current;
    return () => {
      for (const timer of live.values()) clearTimeout(timer);
      live.clear();
    };
  }, []);
  const mark = useCallback((bookingId: string) => {
    const previous = timers.current.get(bookingId);
    if (previous !== undefined) clearTimeout(previous);
    setMarked((current) => new Set(current).add(bookingId));
    timers.current.set(
      bookingId,
      setTimeout(() => {
        timers.current.delete(bookingId);
        setMarked((current) => {
          const next = new Set(current);
          next.delete(bookingId);
          return next;
        });
      }, HIGHLIGHT_MS),
    );
  }, []);
  return { marked, mark };
}

/** The actor rule: another person's change (or none — a website booking) is marked, the viewer's own is not. */
export const isOtherActor = (actorUserId: string | null, meUserId: string | undefined): boolean =>
  actorUserId === null || actorUserId !== meUserId;
