'use client';

import { useQuery } from '@tanstack/react-query';

import {
  type CustomerLookupDto,
  type E164,
  type EmployeePickDto,
  LocationType,
  type QuoteDto,
  type QuoteRequest,
} from '@point/shared';

import { api } from '../api/client';
import { lookupCustomer } from '../pos/queries';
import { bookingKeys } from './booking.keys';

// The server state of the staff booking drawer (add-staff-booking design D12 · AD-PERF-03): what the staff
// types decides what is asked, so nothing here is cached for later — an answer is read again on mount and
// on focus. No mutation is optimistic.

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const;

/** The state of the phone lookup (P3.CUS.02): the customer, a new number, or an answer that did not come. */
export type PhoneLookup =
  | { readonly kind: 'none' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'existing'; readonly customer: CustomerLookupDto }
  | { readonly kind: 'new' }
  | { readonly kind: 'failed' };

/** P3.CUS.02 on a complete number (`phone` = E.164, or null while it is not complete). */
export function usePhoneLookup(phone: E164 | null): PhoneLookup {
  const query = useQuery({
    queryKey: bookingKeys.lookup(phone ?? ''),
    queryFn: () => lookupCustomer(phone ?? ''),
    enabled: phone !== null,
    ...LIVE,
    retry: false,
  });
  if (phone === null) return { kind: 'none' };
  if (query.data !== undefined) {
    // An archived customer is restored by the booking itself (`customer_restored`): an existing one for the staff.
    return query.data.customer === null
      ? { kind: 'new' }
      : { kind: 'existing', customer: query.data.customer };
  }
  return query.isError ? { kind: 'failed' } : { kind: 'loading' };
}

/**
 * P1.EMP.09 — the barbers of the branch on the date who may do every chosen service, at home when `home`
 * (D-EMP-05 · D-BKG-22); `enabled` false for a caller who books only themself.
 */
export function useBookableBarbers(input: {
  readonly branchId: string | undefined;
  readonly date: string;
  readonly serviceIds: readonly string[];
  readonly home: boolean;
  readonly enabled: boolean;
}) {
  const { branchId, date, serviceIds, home, enabled } = input;
  return useQuery({
    queryKey: bookingKeys.barbers(branchId ?? '', date, serviceIds, home),
    queryFn: async () => {
      const query = new URLSearchParams({ branch_id: branchId ?? '', date });
      for (const id of serviceIds) query.append('service_id', id);
      if (home) query.set('home', 'true');
      return (await api<{ items: EmployeePickDto[] }>(`/employees/pickable?${query.toString()}`))
        .items;
    },
    enabled: enabled && branchId !== undefined,
    ...LIVE,
  });
}

/**
 * P2.PRC.06 — the quote of the chosen items for the barber and the date: the prices, the transport fee of a
 * home booking and the total (D-SVC-03). Not cached; an empty item list asks nothing.
 */
export function useBookingQuote(request: QuoteRequest | null) {
  return useQuery({
    queryKey: bookingKeys.quote(JSON.stringify(request)),
    queryFn: () => api<QuoteDto>('/prices/quote', { method: 'POST', body: request }),
    enabled: request !== null,
    staleTime: 0,
    retry: false,
  });
}

/** The quote request of the drawer's choices, or null while one is missing. */
export function quoteRequestOf(input: {
  readonly branchId: string | undefined;
  readonly home: boolean;
  readonly date: string;
  readonly employeeId: string;
  readonly items: readonly { readonly service_id: string; readonly service_variant_id: string }[];
}): QuoteRequest | null {
  const { branchId, home, date, employeeId, items } = input;
  if (branchId === undefined || items.length === 0) return null;
  return {
    branch_id: branchId,
    location_type: home ? LocationType.HOME : LocationType.BRANCH,
    date,
    ...(employeeId === '' ? {} : { employee_id: employeeId }),
    items: items.map((item) => ({
      service_id: item.service_id,
      ...(item.service_variant_id === '' ? {} : { service_variant_id: item.service_variant_id }),
    })),
  };
}
