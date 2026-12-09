'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { BookingDetailsUpdate, BookingDto, BookingStatus } from '@point/shared';

import { api } from '../api/client';
import { calendarKeys } from '../calendar/calendar.keys';
import { bookingKeys } from './booking.keys';

// The reads and the details edit of the staff booking screens (P3.BKG.03 · 05 · 06 · add-staff-booking design
// D8 · D12 · AD-PERF-03): a booking is never treated as fresh — read again on mount and on focus, no polling —
// and the edit writes the booking it returns into the cache. No mutation is optimistic.

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const;

/** P3.BKG.05 — one booking; a refusal (403 / 404) is the screen's state, so it is not retried. */
export function useBooking(id: string) {
  return useQuery({
    queryKey: bookingKeys.detail(id),
    queryFn: () => api<BookingDto>(`/bookings/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** The range of P3.BKG.03: business dates `from` … `to` and the statuses; none = the service's defaults. */
export interface MyBookingsRange {
  readonly from?: string;
  readonly to?: string;
  readonly status?: readonly BookingStatus[];
}

/** P3.BKG.03 — the caller's bookings as a barber (`GET /v1/me/bookings`), ordered by start. */
export function useMyBookings(range: MyBookingsRange = {}) {
  const query = new URLSearchParams();
  if (range.from !== undefined) query.set('from', range.from);
  if (range.to !== undefined) query.set('to', range.to);
  for (const status of range.status ?? []) query.append('status', String(status));
  const text = query.toString();
  return useQuery({
    queryKey: [...bookingKeys.mine, text] as const,
    queryFn: async () =>
      (await api<{ items: BookingDto[] }>(`/me/bookings${text === '' ? '' : `?${text}`}`)).items,
    ...LIVE,
  });
}

/** P3.BKG.06 — the name for this booking and, for HOME, the address and note, with `expected_updated_at`. */
export function useUpdateBooking(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BookingDetailsUpdate) =>
      api<BookingDto>(`/bookings/${id}`, { method: 'PATCH', body }),
    onSuccess: async (booking) => {
      client.setQueryData(bookingKeys.detail(booking.id), booking);
      await Promise.all([
        client.invalidateQueries({ queryKey: bookingKeys.mine }),
        client.invalidateQueries({ queryKey: calendarKeys.all }),
      ]);
    },
  });
}
