'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { BookingDto, CancelReason, CancelRequest } from '@point/shared';

import { api } from '../api/client';
import { calendarKeys } from '../calendar/calendar.keys';
import { cancelReasonKeys } from '../cancel-reasons/queries';
import { bookingKeys } from './booking.keys';

// The writes that change a BOOKED booking (add-booking-reschedule-cancel design D13 · P3.BKG.09). Not optimistic:
// the booking the API returns goes into the detail cache, and the lists and the calendar are read again.

/**
 * P3.CRS.01 without `status` — the ACTIVE reasons in their order, open to every staff member (the *Customer
 * no-show* row included). Under the Settings key, so a change there reaches this list.
 */
export function useActiveCancelReasons(enabled: boolean) {
  return useQuery({
    queryKey: [...cancelReasonKeys.all, 'active'] as const,
    queryFn: async () => (await api<{ items: CancelReason[] }>('/booking-cancel-reasons')).items,
    staleTime: 0,
    enabled,
  });
}

/** P3.BKG.09 — cancel with a reason (and a note when the reason needs one); the cancelled booking comes back. */
export function useCancelBooking(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CancelRequest) =>
      api<BookingDto>(`/bookings/${id}/cancel`, { method: 'POST', body }),
    onSuccess: async (booking) => {
      client.setQueryData(bookingKeys.detail(booking.id), booking);
      await Promise.all([
        client.invalidateQueries({ queryKey: bookingKeys.mine }),
        client.invalidateQueries({ queryKey: calendarKeys.all }),
      ]);
    },
  });
}
