'use client';

import { useQuery } from '@tanstack/react-query';

import { type AvailabilityDates, type AvailabilitySlots, LocationType } from '@point/shared';

import { api } from '../api/client';
import { bookingKeys } from './booking.keys';

// The availability reads of the staff booking drawer (P2.AVL.01 date strip · P2.AVL.02 start times ·
// add-availability-lookup D8 leaves the hooks to add-staff-booking · AD-CAL-05): what is free changes while the
// drawer is open, so nothing is kept — `staleTime: 0`, read again on focus and on reconnect.

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  retry: false,
} as const;

export interface AvailabilityAsk {
  readonly branchId: string | undefined;
  readonly home: boolean;
  /** `<service_id>` or `<service_id>:<service_variant_id>` per item (the quote's item key). */
  readonly items: readonly string[];
  /** '' = any barber. */
  readonly employeeId: string;
}

const base = (ask: AvailabilityAsk): URLSearchParams => {
  const query = new URLSearchParams({
    branch_id: ask.branchId ?? '',
    location_type: String(ask.home ? LocationType.HOME : LocationType.BRANCH),
  });
  for (const item of ask.items) query.append('item', item);
  if (ask.employeeId !== '') query.set('employee_id', ask.employeeId);
  return query;
};

const ready = (ask: AvailabilityAsk) =>
  ask.branchId !== undefined && ask.items.length > 0 && ask.employeeId !== '';

/** P2.AVL.01 — the days of the advance window for the barber and the items: available, full or closed. */
export function useAvailabilityDates(ask: AvailabilityAsk) {
  const query = base(ask).toString();
  return useQuery({
    queryKey: bookingKeys.dates(query),
    queryFn: () => api<AvailabilityDates>(`/availability/dates?${query}`),
    enabled: ready(ask),
    ...LIVE,
  });
}

/** P2.AVL.02 — the start times of one date. */
export function useAvailabilitySlots(ask: AvailabilityAsk, date: string) {
  const query = `${base(ask).toString()}&date=${date}`;
  return useQuery({
    queryKey: bookingKeys.slots(query),
    queryFn: () => api<AvailabilitySlots>(`/availability/slots?${query}`),
    enabled: ready(ask),
    ...LIVE,
  });
}

/** The `item` of one drawer item. */
export const itemKey = (item: {
  readonly service_id: string;
  readonly service_variant_id: string;
}): string =>
  item.service_variant_id === ''
    ? item.service_id
    : `${item.service_id}:${item.service_variant_id}`;
