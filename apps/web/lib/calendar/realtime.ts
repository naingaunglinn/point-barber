import type { RealtimeEnvelope } from '@point/shared';

import type { RealtimeEventEntry, RealtimeMap } from '../realtime/hub';
import { calendarKeys } from './calendar.keys';

// What the calendar refetches when an event arrives (add-booking-calendar-views design D6 · AD-RT-01 · AD-RT-02 ·
// API-RT-03): a booking event invalidates the feed of every view, a schedule or leave event the roster, and the
// first connect after a disconnect everything. Only active queries refetch; the 5-minute interval of the calendar
// hooks stays as the safety net. `on` gets the envelope whole, for the highlight and the open drawer.
// `booking.cancelled` and `booking.started` join the map when `add-booking-reschedule-cancel` and
// `add-booking-visit-start` put them in the shared event list (open on #425).

/** The events whose subject is a booking (`entity_id` = the booking). */
export const BOOKING_EVENTS = ['booking.created', 'booking.updated'] as const;
/** The booking events that change an existing booking — the ones an open drawer must hear about. */
export const BOOKING_CHANGE_EVENTS: readonly string[] = ['booking.updated'];

const LEAVE_EVENTS = ['leave.requested', 'leave.decided', 'leave.cancelled'] as const;

export interface CalendarRealtimeHandlers {
  /** A booking event arrived; the screen marks and announces it and hands it to the open drawer. */
  readonly onBooking: (envelope: RealtimeEnvelope) => void;
}

/** The map of one mounted calendar; `handlers` are read at each event, so a new render's closures run. */
export function calendarRealtimeMap(handlers: CalendarRealtimeHandlers): RealtimeMap {
  const booking: RealtimeEventEntry = {
    keys: () => [calendarKeys.bookingsRoot],
    on: handlers.onBooking,
  };
  const roster: RealtimeEventEntry = { keys: () => [calendarKeys.rosterRoot] };
  return {
    events: {
      ...Object.fromEntries(BOOKING_EVENTS.map((name) => [name, booking])),
      'schedule.changed': roster,
      ...Object.fromEntries(LEAVE_EVENTS.map((name) => [name, roster])),
    },
    connect: { keys: () => [calendarKeys.all] },
    safetyNet: [calendarKeys.all],
  };
}
