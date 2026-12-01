'use client';

import { useQuery } from '@tanstack/react-query';

import type { CursorPage, ServiceCategoryDto, ServiceListItemDto } from '@point/shared';

import { api } from '../api/client';

// The Settings › Services & categories list's server state (AD-STATE-01 · AD-RT-02 · add-service-catalogue
// design D11): no realtime event reaches the screen, so the categories are loaded again on mount and on
// window focus; the services come page by page through `usePagedList`.

export const serviceKeys = {
  categories: ['service-categories', { management: true }] as const,
};

/** The services list filters of the screen: the search text, the status codes, the branch of the chip. */
export interface ServiceListFilters {
  readonly q?: string | undefined;
  readonly status?: readonly number[] | undefined;
  readonly branchId?: string | undefined;
}

/** P2.SVC.01 — one page of the management list (a `status` is always sent: it is not the picker view). */
export function fetchServicesPage(
  filters: ServiceListFilters,
  request: { readonly limit: number; readonly cursor: string | null },
): Promise<CursorPage<ServiceListItemDto>> {
  const query = new URLSearchParams();
  query.set('limit', String(request.limit));
  if (request.cursor !== null) query.set('cursor', request.cursor);
  const text = filters.q?.trim() ?? '';
  if (text !== '') query.set('q', text);
  const statuses =
    filters.status !== undefined && filters.status.length > 0 ? filters.status : [0, 1];
  for (const status of statuses) query.append('status', String(status));
  if (filters.branchId !== undefined) query.set('branch_id', filters.branchId);
  return api<CursorPage<ServiceListItemDto>>(`/services?${query.toString()}`);
}

/** P2.CAT.01 — every category, active and inactive, in catalogue order (the Category column). */
export function useServiceCategories(enabled = true) {
  return useQuery({
    queryKey: serviceKeys.categories,
    queryFn: async () =>
      (await api<{ items: ServiceCategoryDto[] }>('/service-categories?status=0&status=1')).items,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    enabled,
  });
}
