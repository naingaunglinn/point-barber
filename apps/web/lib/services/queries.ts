'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CategoryCreateBody,
  CategoryUpdateBody,
  CursorPage,
  ServiceCategoryDto,
  ServiceListItemDto,
} from '@point/shared';

import { api } from '../api/client';

// The Settings › Services & categories list's server state (AD-STATE-01 · AD-RT-02 · add-service-catalogue
// design D11): no realtime event reaches the screen, so the categories are loaded again on mount and on
// window focus; the services come page by page through `usePagedList`.

export const serviceKeys = {
  /** The root of every category query: a category write invalidates it. */
  categoriesRoot: ['service-categories'] as const,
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

/**
 * P2.CAT.01 — every category, active and inactive, in catalogue order, with `service_count` (the Category column
 * and the category panel).
 */
export function useServiceCategories(enabled = true) {
  return useQuery({
    queryKey: serviceKeys.categories,
    queryFn: async () =>
      (
        await api<{ items: ServiceCategoryDto[] }>(
          '/service-categories?status=0&status=1&include_counts=true',
        )
      ).items,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    enabled,
  });
}

function useCategoryWrite<Variables, Result>(request: (variables: Variables) => Promise<Result>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => client.invalidateQueries({ queryKey: serviceKeys.categoriesRoot }),
  });
}

/** P2.CAT.02 — a new category, last in the order (SC2 ★). */
export function useCreateServiceCategory() {
  return useCategoryWrite((body: CategoryCreateBody) =>
    api<ServiceCategoryDto>('/service-categories', { method: 'POST', body }),
  );
}

/** P2.CAT.03 — the changed members and `expected_updated_at`. */
export function useUpdateServiceCategory(id: string) {
  return useCategoryWrite((body: CategoryUpdateBody) =>
    api<ServiceCategoryDto>(`/service-categories/${id}`, { method: 'PATCH', body }),
  );
}

/** P2.CAT.04 — archive (409 `category_in_use { count }` while services remain). */
export function useArchiveServiceCategory() {
  return useCategoryWrite((id: string) =>
    api<ServiceCategoryDto>(`/service-categories/${id}/archive`, { method: 'POST' }),
  );
}

/** P2.CAT.05 — every non-archived id in the new order. */
export function useReorderServiceCategories() {
  return useCategoryWrite((ids: readonly string[]) =>
    api<{ items: ServiceCategoryDto[] }>('/service-categories/order', {
      method: 'PUT',
      body: { ids: [...ids] },
    }),
  );
}
