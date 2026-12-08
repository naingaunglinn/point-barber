'use client';

import { useQuery } from '@tanstack/react-query';

import {
  type CursorPage,
  type CustomerLookupDto,
  type E164,
  type EmployeePickDto,
  LocationType,
  type QuoteDto,
  type QuoteRequest,
  type OptionsViewDto,
  type ServiceListItemDto,
  type VariantCellDto,
  type Mmk,
  moneyFromWire,
  moneyToWire,
  sumMoney,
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

/** P2.PRC.06 takes at most 20 items; a longer booking asks in chunks (staff bookings have no maximum — owner #8). */
const QUOTE_ITEMS_MAX = 20;

/** The quote of every item: the chunks' items and subtotals together, the transport fee once. */
export async function fetchQuote(request: QuoteRequest): Promise<QuoteDto> {
  const answers: QuoteDto[] = [];
  for (let at = 0; at < request.items.length; at += QUOTE_ITEMS_MAX) {
    answers.push(
      await api<QuoteDto>('/prices/quote', {
        method: 'POST',
        body: { ...request, items: request.items.slice(at, at + QUOTE_ITEMS_MAX) },
      }),
    );
  }
  const [first, ...rest] = answers;
  if (first === undefined) throw new RangeError('A quote needs at least one item');
  return rest.reduce<QuoteDto>(
    (sum, next) => ({
      ...sum,
      complete: sum.complete && next.complete,
      items: [...sum.items, ...next.items],
      subtotal_amount: moneyToWire(
        sumMoney([moneyFromWire(sum.subtotal_amount), moneyFromWire(next.subtotal_amount)]),
      ),
      duration_minutes: sum.duration_minutes + next.duration_minutes,
      block_minutes: sum.block_minutes + next.block_minutes,
    }),
    first,
  );
}

/**
 * P2.PRC.06 — the quote of the chosen items for the barber and the date: the prices, the transport fee of a
 * home booking and the subtotal (D-SVC-03). Not cached; no items asks nothing.
 */
export function useBookingQuote(request: QuoteRequest | null) {
  return useQuery({
    queryKey: bookingKeys.quote(JSON.stringify(request)),
    queryFn: () => fetchQuote(request as QuoteRequest),
    enabled: request !== null,
    staleTime: 0,
    retry: false,
  });
}

/** The total of a quote: its subtotal and the transport fee (P3-RULE-05 · D-SVC-06) — what Save sends to be checked. */
export function quoteTotal(quote: QuoteDto): Mmk {
  return sumMoney([
    moneyFromWire(quote.subtotal_amount),
    moneyFromWire(quote.transport_fee_amount),
  ]);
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

/** P2.SVC.01 — the services of the catalogue the branch sells, every pricing mode, catalogue order. */
export function useBookingServices(branchId: string | undefined) {
  return useQuery({
    queryKey: bookingKeys.services(branchId ?? ''),
    queryFn: async () =>
      (await api<CursorPage<ServiceListItemDto>>(`/services?branch_id=${branchId}&limit=100`))
        .items,
    enabled: branchId !== undefined,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
  });
}

/** P2.OPT.01 — the option groups and values of an OPTIONS service; waits for the picker to open. */
export function useServiceOptions(serviceId: string | null) {
  return useQuery({
    queryKey: bookingKeys.options(serviceId ?? ''),
    queryFn: () => api<OptionsViewDto>(`/services/${serviceId}/options`),
    enabled: serviceId !== null,
    ...LIVE,
    retry: false,
  });
}

/** P2.OPT.03 — the combinations of an OPTIONS service at the branch, with the price and duration of the date. */
export function useVariantCells(input: {
  readonly serviceId: string | null;
  readonly branchId: string | undefined;
  readonly home: boolean;
  readonly date: string;
}) {
  const { serviceId, branchId, home, date } = input;
  return useQuery({
    queryKey: bookingKeys.cells(serviceId ?? '', branchId ?? '', home, date),
    queryFn: async () =>
      (
        await api<{ items: VariantCellDto[] }>(
          `/services/${serviceId}/variants?branch_id=${branchId}&location_type=${home ? LocationType.HOME : LocationType.BRANCH}&as_of=${date}`,
        )
      ).items,
    enabled: serviceId !== null && branchId !== undefined,
    ...LIVE,
    retry: false,
  });
}
