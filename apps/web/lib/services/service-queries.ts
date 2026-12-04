'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  BranchesSetBody,
  ServiceCreateBody,
  ServiceDto,
  ServiceUpdateBody,
} from '@point/shared';

import { api } from '../api/client';
import { serviceKeys } from './queries';

// The service page's server state (AD-STATE-01 · AD-RT-02 · add-service-catalogue design D11): no realtime
// event reaches the screen, so a service is loaded again on mount and on window focus. Each write
// (P2.SVC.02 / 04 / 05 / 06) puts the service it answers into the cache and invalidates the lists and the
// category counts. No write is optimistic (CG-UI-08).

export const serviceDetailKeys = {
  /** The list screen's own server state (a `['services', filters]` query, when one is cached). */
  lists: ['services'] as const,
  detail: (id: string) => ['service', id] as const,
};

/** P2.SVC.03 — one service; a refusal (403 / 404) is the page's state, so it is not retried. */
export function useService(id: string, enabled = true) {
  return useQuery({
    queryKey: serviceDetailKeys.detail(id),
    queryFn: () => api<ServiceDto>(`/services/${id}`),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: false,
    enabled,
  });
}

function useServiceWrite<Variables>(request: (variables: Variables) => Promise<ServiceDto>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: async (service) => {
      client.setQueryData(serviceDetailKeys.detail(service.id), service);
      await Promise.all([
        client.invalidateQueries({ queryKey: serviceDetailKeys.lists }),
        client.invalidateQueries({ queryKey: serviceKeys.categoriesRoot }),
      ]);
    },
  });
}

/** P2.SVC.02 — create a service with its branches. */
export function useCreateService() {
  return useServiceWrite((body: ServiceCreateBody) =>
    api<ServiceDto>('/services', { method: 'POST', body }),
  );
}

/** P2.SVC.04 — the changed members of a service and `expected_updated_at`. */
export function useUpdateService(id: string) {
  return useServiceWrite((body: ServiceUpdateBody) =>
    api<ServiceDto>(`/services/${id}`, { method: 'PATCH', body }),
  );
}

/** P2.SVC.06 — the changed branch rows. */
export function useSetServiceBranches(id: string) {
  return useServiceWrite((body: BranchesSetBody) =>
    api<ServiceDto>(`/services/${id}/branches`, { method: 'PUT', body }),
  );
}

/** P2.SVC.05 — archive (a repeat answers the same row). */
export function useArchiveService(id: string) {
  return useServiceWrite(() => api<ServiceDto>(`/services/${id}/archive`, { method: 'POST' }));
}
