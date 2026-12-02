'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CursorPage,
  EmployeePickDto,
  PriceCellDto,
  PriceCopyRequest,
  PriceGridDto,
  PriceGridWrite,
  PriceRowDto,
  PriceWithdrawRequest,
  ServiceDto,
  WarningDto,
} from '@point/shared';

import { api } from '../api/client';
import { priceKeys } from './prices.keys';

// The price page's server state (AD-STATE-01 · AD-PERF-03 · add-service-prices design D9): the grid of a
// branch, location and date (P2.PRC.01), never treated as fresh — loaded again on mount, on window focus and
// on reconnect, since no realtime event reaches the page yet (`catalogue.changed` waits for the realtime
// gateway). Each write (PUT, copy, withdraw) answers with the grid as of today and none is optimistic: the
// answer is cached, and every other grid of the service is loaded again when opened. Nothing is queued offline
// (AD-STATE-05).

export const LOCATION = { shop: 1, home: 2 } as const;
export type PriceLocation = keyof typeof LOCATION;

const fresh = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
} as const;

/** P2.SVC.03 — the service: pricing mode, branches with their duration, and its options. */
export function useServiceDetail(serviceId: string, enabled = true) {
  return useQuery({
    queryKey: priceKeys.detail(serviceId),
    queryFn: () => api<ServiceDto>(`/services/${serviceId}`),
    ...fresh,
    enabled,
  });
}

/** P2.PRC.01 — one read of a grid (the copy reads the source branch's grid of today with it). */
export function fetchPriceGrid(
  serviceId: string,
  branchId: string,
  location: PriceLocation,
  asOf: string | null,
): Promise<PriceGridDto> {
  const query = new URLSearchParams({
    branch_id: branchId,
    location_type: String(LOCATION[location]),
  });
  if (asOf !== null) query.set('as_of', asOf);
  return api<PriceGridDto>(`/services/${serviceId}/prices?${query.toString()}`);
}

/** P2.PRC.01 — the grid of a branch and location as of `asOf` (null = today, MMT). */
export function usePriceGrid(
  serviceId: string,
  branchId: string | undefined,
  location: PriceLocation,
  asOf: string | null,
  enabled = true,
) {
  return useQuery({
    queryKey: priceKeys.grid(serviceId, branchId ?? '', location, asOf ?? 'today'),
    queryFn: () => fetchPriceGrid(serviceId, branchId ?? '', location, asOf),
    ...fresh,
    enabled: enabled && branchId !== undefined,
  });
}

/** P1.EMP.09 — the employees of the branch on the date, for the barber rows. */
export function usePickableEmployees(branchId: string | undefined, date: string, enabled = true) {
  return useQuery({
    queryKey: priceKeys.pickable(branchId ?? '', date),
    queryFn: async () =>
      (
        await api<{ items: EmployeePickDto[] }>(
          `/employees/pickable?branch_id=${branchId ?? ''}&date=${date}`,
        )
      ).items,
    ...fresh,
    enabled: enabled && branchId !== undefined,
  });
}

/** P2.PRC.03 — one page of the history of a cell, newest first, withdrawn rows included. */
export function fetchPriceHistory(
  serviceId: string,
  key: {
    readonly branchId: string;
    readonly location: PriceLocation;
    readonly variantId: string | null;
    readonly employeeId: string | null;
  },
  request: { readonly limit: number; readonly cursor: string | null },
): Promise<CursorPage<PriceRowDto>> {
  const query = new URLSearchParams({
    branch_id: key.branchId,
    location_type: String(LOCATION[key.location]),
    limit: String(request.limit),
  });
  if (key.variantId !== null) query.set('service_variant_id', key.variantId);
  if (key.employeeId !== null) query.set('employee_id', key.employeeId);
  if (request.cursor !== null) query.set('cursor', request.cursor);
  return api<CursorPage<PriceRowDto>>(`/services/${serviceId}/prices/history?${query.toString()}`);
}

export interface PriceWriteAnswer extends PriceGridDto {
  readonly warnings?: readonly WarningDto[];
}

/** After a write the answer is today's grid of the branch; every other grid of the service is reloaded. */
function useAfterWrite(serviceId: string) {
  const client = useQueryClient();
  return (grid: PriceGridDto) => {
    client.setQueryData(
      priceKeys.grid(
        serviceId,
        grid.branch_id,
        grid.location_type === LOCATION.home ? 'home' : 'shop',
        'today',
      ),
      grid,
    );
    void client.invalidateQueries({
      queryKey: priceKeys.service(serviceId),
      predicate: (query) => query.queryKey[2] === 'grid' || query.queryKey[2] === 'history',
    });
  };
}

/** P2.PRC.02 — one PUT with every cell of the editor. */
export function useSetPrices(serviceId: string) {
  const after = useAfterWrite(serviceId);
  return useMutation({
    mutationFn: (body: PriceGridWrite) =>
      api<PriceWriteAnswer>(`/services/${serviceId}/prices`, { method: 'PUT', body }),
    onSuccess: after,
  });
}

/** P2.PRC.04 — copy the source branch's grid of today into this branch from the date. */
export function useCopyPrices(serviceId: string) {
  const after = useAfterWrite(serviceId);
  return useMutation({
    mutationFn: (body: PriceCopyRequest) =>
      api<PriceWriteAnswer>(`/services/${serviceId}/prices/copy`, { method: 'POST', body }),
    onSuccess: after,
  });
}

/** P2.PRC.05 — withdraw the scheduled grid that starts on the date. */
export function useWithdrawPrices(serviceId: string) {
  const after = useAfterWrite(serviceId);
  return useMutation({
    mutationFn: (body: PriceWithdrawRequest) =>
      api<PriceGridDto>(`/services/${serviceId}/prices/withdraw`, { method: 'POST', body }),
    onSuccess: after,
  });
}

export type { PriceCellDto };
