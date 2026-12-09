import { type Room, branchRoom, toMmtIso, userRoom } from '@point/shared';

import type { DomainEvent } from '../../../common/events/domain-events.js';

// The two booking events (add-staff-booking design D7 · API-RT-02 · RT-11 = B): one payload shape for
// `booking.created` and `booking.updated` — ids, instants and codes, never an amount or a name — and the
// top-level `rooms` member: the branch and the booked barber's user. #6's catalogue entries (`packages/shared`
// `bookingCreated` / `bookingUpdated`) lift `branch_id` and `actor_user_id` into the envelope.

export const BOOKING_CREATED = 'booking.created';
export const BOOKING_UPDATED = 'booking.updated';

export interface BookingEventSource {
  readonly id: string;
  readonly branch_id: string;
  readonly booked_employee_id: string;
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly status: number;
  readonly channel: number;
  readonly location_type: number;
}

/** The event to collect inside the transaction; `barberUserId` is null for a barber without a user. */
export function bookingEvent(
  name: typeof BOOKING_CREATED | typeof BOOKING_UPDATED,
  booking: BookingEventSource,
  actorUserId: string | null,
  barberUserId: string | null,
): DomainEvent {
  const rooms: Room[] = [branchRoom(booking.branch_id)];
  if (barberUserId !== null) rooms.push(userRoom(barberUserId));
  return {
    name,
    payload: {
      booking_id: booking.id,
      branch_id: booking.branch_id,
      booked_employee_id: booking.booked_employee_id,
      starts_at: toMmtIso(booking.starts_at),
      ends_at: toMmtIso(booking.ends_at),
      status: booking.status,
      channel: booking.channel,
      location_type: booking.location_type,
      actor_user_id: actorUserId,
    },
    rooms,
  };
}

/**
 * `booking.updated` after a reschedule (add-booking-reschedule-cancel design D11 · API-RT-03): the same payload plus
 * `previous_employee_id` and `previous_starts_at`, to the branch and the user rooms of the old and the new booked
 * barber (each only when that barber has a user).
 */
export function bookingRescheduledEvent(
  booking: BookingEventSource,
  previous: { readonly employee_id: string; readonly starts_at: Date },
  actorUserId: string | null,
  barberUserIds: readonly (string | null)[],
): DomainEvent {
  const rooms: Room[] = [branchRoom(booking.branch_id)];
  for (const userId of barberUserIds) {
    if (userId !== null && !rooms.includes(userRoom(userId))) rooms.push(userRoom(userId));
  }
  return {
    name: BOOKING_UPDATED,
    payload: {
      ...bookingEvent(BOOKING_UPDATED, booking, actorUserId, null).payload,
      previous_employee_id: previous.employee_id,
      previous_starts_at: toMmtIso(previous.starts_at),
    },
    rooms,
  };
}

export const BOOKING_CANCELLED = 'booking.cancelled';

/**
 * `booking.cancelled` (add-booking-reschedule-cancel design D8 · D11 · Part 3 §8): ids, the start, the actor code and,
 * for the no-show reason only, `reason_system_code` — never a name or a note. To the branch and the booked barber's user.
 */
export function bookingCancelledEvent(
  booking: Pick<BookingEventSource, 'id' | 'branch_id' | 'starts_at'>,
  cancel: { readonly actor: number; readonly reason_system_code: number | null },
  actorUserId: string | null,
  barberUserId: string | null,
): DomainEvent {
  const rooms: Room[] = [branchRoom(booking.branch_id)];
  if (barberUserId !== null) rooms.push(userRoom(barberUserId));
  return {
    name: BOOKING_CANCELLED,
    payload: {
      booking_id: booking.id,
      branch_id: booking.branch_id,
      starts_at: toMmtIso(booking.starts_at),
      cancelled_by_actor: cancel.actor,
      ...(cancel.reason_system_code === null
        ? {}
        : { reason_system_code: cancel.reason_system_code }),
      actor_user_id: actorUserId,
    },
    rooms,
  };
}
