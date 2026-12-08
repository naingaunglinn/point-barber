import type { BookingListFilter } from '@point/shared';

// The query keys of the booking screens (CG-UI-07 · add-booking-list design D6 / "Shared pieces"): every query and
// invalidation of lib/booking takes its key from here. Invalidating `all` reloads every bookings list — the
// booking saves of add-staff-booking, and later of reschedule, cancel and start, call it.

export const bookingKeys = {
  all: ['bookings'] as const,
  list: (filter: BookingListFilter, limit: number) => ['bookings', 'list', filter, limit] as const,
};
