'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CursorPage,
  Supplier,
  SupplierCreate,
  SupplierUpdate,
} from '@point/shared';

import { api } from '../api/client';
import { LIVE, usePagedQuery } from '../list/use-paged-query';
import { catalogueKeys, type SupplierFilters } from '../products/products.keys';

// Stock › Suppliers server state (add-product-catalogue design D11 · AD-STATE-01 · AD-PERF-03): the list is
// loaded again on mount and on window focus, and each own write (P6.SUP.03 – 07) invalidates it; none is
// optimistic (CG-UI-08).

function listPath(filters: SupplierFilters, limit: number, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filters.q.trim() !== '') query.set('q', filters.q.trim());
  for (const status of filters.statuses) query.append('status', String(status));
  if (filters.includeArchived) query.set('include_archived', 'true');
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/suppliers?${query.toString()}`;
}

/** P6.SUP.01 — a page of suppliers by name, 25 at a time. */
export function useSupplierList(filters: SupplierFilters) {
  return usePagedQuery<Supplier>({
    queryKey: catalogueKeys.suppliers(filters),
    fetchPage: ({ limit, cursor }) => api<CursorPage<Supplier>>(listPath(filters, limit, cursor)),
    resetKey: JSON.stringify(filters),
  });
}

/** P6.SUP.04 — one supplier (the drawer of `?drawer=supplier:<id>`); not loaded while `enabled` is false. */
export function useSupplier(id: string, enabled = true) {
  return useQuery({
    queryKey: catalogueKeys.supplier(id),
    queryFn: () => api<Supplier>(`/suppliers/${id}`),
    retry: false,
    enabled,
    ...LIVE,
  });
}

function useSupplierWrite<Body, Answer>(request: (body: Body) => Promise<Answer>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: () => client.invalidateQueries({ queryKey: catalogueKeys.suppliersRoot }),
  });
}

/** P6.SUP.03 — a new supplier. */
export function useCreateSupplier() {
  return useSupplierWrite((body: SupplierCreate) =>
    api<Supplier>('/suppliers', { method: 'POST', body }),
  );
}

/** P6.SUP.05 — the changed members and `expected_updated_at`. */
export function useUpdateSupplier(id: string) {
  return useSupplierWrite((body: SupplierUpdate) =>
    api<Supplier>(`/suppliers/${id}`, { method: 'PATCH', body }),
  );
}

/** P6.SUP.06 / 07 — archive and restore. */
export function useArchiveSupplier() {
  return useSupplierWrite((id: string) =>
    api<Supplier>(`/suppliers/${id}/archive`, { method: 'POST' }),
  );
}

export function useRestoreSupplier() {
  return useSupplierWrite((id: string) =>
    api<Supplier>(`/suppliers/${id}/restore`, { method: 'POST' }),
  );
}
