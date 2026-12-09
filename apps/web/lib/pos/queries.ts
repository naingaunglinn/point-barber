'use client';

import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  type CollectorList,
  type CursorPage,
  type CustomerLookupDto,
  HttpStatus,
  LocationType,
  type PaymentMethodDto,
  type QuoteDto,
  type QuoteItemDto,
  type ReceiptViewDto,
  type RequestLookupDto,
  type SaleDto,
  type ServiceCategoryDto,
  type ServiceListItemDto,
  type VisitDto,
  VisitStatus,
} from '@point/shared';

import { ApiProblem, api, apiBlob } from '../api/client';
import { posKeys } from './pos.keys';

// The walk-in's server state (add-walkin-visit-checkout design D11 · AD-PERF-03 / 04 · ADR-008): open
// visits and a sale are never treated as fresh — loaded again on mount, on window focus and on
// reconnect, with no polling — and every mutation writes the Visit / Sale it returns into the cache and
// invalidates the open visits. Catalogue lists stay 5 minutes. No mutation is optimistic. The keys come
// from the key factory of ./pos.keys (CG-UI-07).

const LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const;
const CATALOGUE = { staleTime: 5 * 60_000, refetchOnWindowFocus: true } as const;

const OPEN_VISITS = `/me/visits?status=${VisitStatus.STARTED}&status=${VisitStatus.COMPLETED}`;

/** P4.VIS.02 — the caller's open visits (STARTED and COMPLETED, any date), oldest first. */
export function useOpenVisits() {
  return useQuery({
    queryKey: posKeys.openVisits,
    queryFn: async () => (await api<{ items: VisitDto[] }>(OPEN_VISITS)).items,
    ...LIVE,
  });
}

/** P4.SAL.02 — one sale. */
export function useSale(id: string) {
  return useQuery({
    queryKey: posKeys.sale(id),
    queryFn: () => api<SaleDto>(`/sales/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P4.SAL.14 — the "Collected by" choices of a sale, in the server's order (clocked in first). */
export function useCollectors(saleId: string) {
  return useQuery({
    queryKey: posKeys.collectors(saleId),
    queryFn: () => api<CollectorList>(`/sales/${saleId}/collectors`),
    ...LIVE,
    retry: false,
  });
}

/** P4.VIS.04 — the visit of a sale (header, state); waits for the sale's `visit_id`. */
export function useVisit(id: string | null | undefined) {
  return useQuery({
    queryKey: posKeys.visit(id ?? ''),
    queryFn: () => api<VisitDto>(`/visits/${id}`),
    enabled: id !== null && id !== undefined,
    ...LIVE,
    retry: false,
  });
}

/** P2.SVC.01 — the simple services sold at the branch, catalogue order (START chips, picker). */
export function useServices(branchId: string | undefined) {
  return useQuery({
    queryKey: posKeys.services(branchId),
    queryFn: async () =>
      (
        await api<CursorPage<ServiceListItemDto>>(
          `/services?branch_id=${branchId}&pricing_mode=1&limit=100`,
        )
      ).items,
    enabled: branchId !== undefined,
    ...CATALOGUE,
  });
}

/**
 * P2.SVC.01 — every service sold at the branch, simple and option, catalogue order: the picker of a sale's
 * lines (add-option-services task 7.1 — an option service is a row without a price) and the durations of its
 * lines. The START chips keep `useServices`.
 */
export function useOfferedServices(branchId: string | undefined) {
  return useQuery({
    queryKey: posKeys.offered(branchId),
    queryFn: async () =>
      (await api<CursorPage<ServiceListItemDto>>(`/services?branch_id=${branchId}&limit=100`))
        .items,
    enabled: branchId !== undefined,
    ...CATALOGUE,
  });
}

/** P2.CAT.01 — the ACTIVE categories in `sort_order`; `enabled` false for a sale that offers no service. */
export function useCategories(enabled = true) {
  return useQuery({
    queryKey: posKeys.categories,
    queryFn: async () => (await api<{ items: ServiceCategoryDto[] }>('/service-categories')).items,
    enabled,
    ...CATALOGUE,
  });
}

/** P4.PMT.01 — the ACTIVE payment methods, Cash first. */
export function usePaymentMethods() {
  return useQuery({
    queryKey: posKeys.paymentMethods,
    queryFn: async () => (await api<{ items: PaymentMethodDto[] }>('/payment-methods')).items,
    ...CATALOGUE,
  });
}

/** P2.PRC.06 accepts at most 20 items per quote. */
const QUOTE_ITEMS_MAX = 20;

/**
 * P2.PRC.06 — the prices the picker shows: this branch, this performer, the visit's business date
 * (today on the START sheet), so a row shows the price the line will record (P4-RULE-05). Not cached.
 */
export function useQuote(input: {
  readonly branchId: string | undefined;
  readonly employeeId: string | undefined;
  readonly date: string | undefined;
  readonly serviceIds: readonly string[] | undefined;
  /** The visit's `location_type`: a HOME visit is quoted at the HOME location (P4-RULE-05); 1 when absent. */
  readonly location?: number | undefined;
}) {
  const { branchId, employeeId, date, serviceIds, location = LocationType.BRANCH } = input;
  return useQuery({
    queryKey: posKeys.quote(branchId, employeeId, date, serviceIds, location),
    queryFn: async () => {
      const ids = serviceIds ?? [];
      const items: QuoteItemDto[] = [];
      for (let at = 0; at < ids.length; at += QUOTE_ITEMS_MAX) {
        const quote = await api<QuoteDto>('/prices/quote', {
          method: 'POST',
          body: {
            branch_id: branchId,
            location_type: location,
            date,
            employee_id: employeeId,
            items: ids.slice(at, at + QUOTE_ITEMS_MAX).map((service_id) => ({ service_id })),
          },
        });
        items.push(...quote.items);
      }
      return items;
    },
    enabled:
      branchId !== undefined &&
      employeeId !== undefined &&
      date !== undefined &&
      serviceIds !== undefined &&
      serviceIds.length > 0,
    staleTime: 0,
  });
}

/** P4.RCP.01 `format=json` — the on-screen receipt of a FINISHED sale. */
export function useReceipt(saleId: string, enabled: boolean) {
  return useQuery({
    queryKey: posKeys.receipt(saleId),
    queryFn: () => api<ReceiptViewDto>(`/sales/${saleId}/receipt?format=json`),
    enabled,
    staleTime: 0,
  });
}

/**
 * P4.RCP.01 `format=pdf` — the receipt file of a FINISHED sale, loaded as soon as the screen shows the
 * sale, so "View / share PDF" can share or open it in the tap itself (the share sheet and a new tab
 * need the user's gesture — task 13.6). A finished receipt never changes: loaded once.
 */
export function useReceiptPdf(saleId: string) {
  return useQuery({
    queryKey: posKeys.receiptPdf(saleId),
    queryFn: () => apiBlob(`/sales/${saleId}/receipt?format=pdf`),
    staleTime: Infinity,
    retry: false,
  });
}

/** P4.REQ.01 — what was saved under a key; null when nothing was (404). */
export async function lookupRequest(key: string): Promise<RequestLookupDto | null> {
  try {
    return await api<RequestLookupDto>(`/me/requests/${key}`);
  } catch (error) {
    if (error instanceof ApiProblem && error.status === HttpStatus.NOT_FOUND) return null;
    throw error;
  }
}

/** P3.CUS.02 — the phone lookup of the Finish step. */
export function lookupCustomer(
  phone: string,
): Promise<{ customer: CustomerLookupDto | null; archived?: true }> {
  return api(`/customers/lookup?phone=${encodeURIComponent(phone)}`);
}

/** After a mutation: the returned sale (and its visit) into the cache; the open visits reload. */
export function storeSale(client: QueryClient, sale: SaleDto): void {
  client.setQueryData(posKeys.sale(sale.id), sale);
  void client.invalidateQueries({ queryKey: posKeys.openVisits });
  if (sale.visit_id !== null) {
    void client.invalidateQueries({ queryKey: posKeys.visit(sale.visit_id) });
  }
}

export function storeVisit(client: QueryClient, visit: VisitDto): void {
  client.setQueryData(posKeys.visit(visit.id), visit);
  client.setQueryData(posKeys.sale(visit.sale.id), visit.sale);
  void client.invalidateQueries({ queryKey: posKeys.openVisits });
}

/** The cache writers bound to the app's query client. */
export function useStore() {
  const client = useQueryClient();
  return {
    sale: (sale: SaleDto) => storeSale(client, sale),
    visit: (visit: VisitDto) => storeVisit(client, visit),
    reloadSale: (id: string) => client.invalidateQueries({ queryKey: posKeys.sale(id) }),
  };
}
