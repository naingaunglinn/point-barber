'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AvailabilityDates,
  AvailabilitySlots,
  BookingDto,
  ReschedulePreviewDto,
  RescheduleRequest,
} from '@point/shared';

import { api } from '../api/client';
import { calendarKeys } from '../calendar/calendar.keys';
import { bookingKeys } from './booking.keys';

// The reads and writes of the reschedule screen (add-booking-reschedule-cancel design D6 · D13 · P3.BKG.07 / 08 /
// 11 / 12 · AD-CAL-05): what is free changes while the screen is open, so nothing is kept (`staleTime` 0, read again
// on focus). The keys are per booking and carry the barber and the place asked for. No write is optimistic.

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: false,
} as const;

/** What differs from the booking: the barber and the place (`location_type`); absent = the booking's own. */
export interface RescheduleAsk {
  readonly employeeId?: string;
  readonly locationType?: number;
}

const queryOf = (ask: RescheduleAsk, date?: string): string => {
  const query = new URLSearchParams();
  if (ask.employeeId !== undefined) query.set('employee_id', ask.employeeId);
  if (ask.locationType !== undefined) query.set('location_type', String(ask.locationType));
  if (date !== undefined) query.set('date', date);
  return query.toString();
};

/** P3.BKG.11 — the date strip of this booking. */
export function useRescheduleDates(id: string, ask: RescheduleAsk) {
  const query = queryOf(ask);
  return useQuery({
    queryKey: [...bookingKeys.all, 'reschedule', id, 'dates', query] as const,
    queryFn: () => api<AvailabilityDates>(`/bookings/${id}/availability/dates?${query}`),
    ...LIVE,
  });
}

/** P3.BKG.12 — the start times of one date for this booking. */
export function useRescheduleSlots(id: string, ask: RescheduleAsk, date: string) {
  const query = queryOf(ask, date);
  return useQuery({
    queryKey: [...bookingKeys.all, 'reschedule', id, 'slots', query] as const,
    queryFn: () => api<AvailabilitySlots>(`/bookings/${id}/availability/slots?${query}`),
    ...LIVE,
  });
}

/** P3.BKG.07 — the dry run: the booking now and as it would be, and what the price does. */
export function usePreviewReschedule(id: string) {
  return useMutation({
    mutationFn: (body: RescheduleRequest) =>
      api<ReschedulePreviewDto>(`/bookings/${id}/reschedule/preview`, { method: 'POST', body }),
  });
}

/** P3.BKG.08 — the reschedule; the booking comes back (with `warnings`, always empty) and goes into the cache. */
export function useReschedule(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RescheduleRequest) =>
      api<BookingDto>(`/bookings/${id}/reschedule`, { method: 'POST', body }),
    onSuccess: async (booking) => {
      client.setQueryData(bookingKeys.detail(booking.id), booking);
      await Promise.all([
        client.invalidateQueries({ queryKey: bookingKeys.mine }),
        client.invalidateQueries({ queryKey: calendarKeys.all }),
      ]);
    },
  });
}
