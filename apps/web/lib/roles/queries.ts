'use client';

import { useQuery } from '@tanstack/react-query';

import type { PermissionDto, RoleDto } from '@point/shared';

import { api } from '../api/client';
import { roleKeys } from './roles.keys';

// The role screens' server state (add-role-permission-matrix design D9 · P1.RL.01 / 03 · P1.PERM.01). No role
// event exists (Part 1 §11), so a page reads again whenever it opens; a refusal (403 / 404) is the page's state, so
// it is not retried. The role list is one bounded answer (no paging — API-PERM-03 · RM3), and `include_archived`
// is a separate key so a list with and without the archived roles never share a cache entry.

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** P1.RL.01 — the roles, with `include_archived` on request. */
export function useRoles(archived: boolean) {
  return useQuery({
    queryKey: roleKeys.list(archived),
    queryFn: () =>
      api<{ items: RoleDto[] }>(`/roles${archived ? '?include_archived=true' : ''}`).then(
        (page) => page.items,
      ),
    ...LIVE,
    retry: false,
  });
}

/** P1.RL.03 — one role with its permission codes. */
export function useRole(id: string) {
  return useQuery({
    queryKey: roleKeys.detail(id),
    queryFn: () => api<RoleDto>(`/roles/${id}`),
    ...LIVE,
    retry: false,
  });
}

/** P1.PERM.01 — the permission catalogue of the server. */
export function usePermissions() {
  return useQuery({
    queryKey: roleKeys.permissions,
    queryFn: () => api<{ items: PermissionDto[] }>('/permissions').then((page) => page.items),
    retry: false,
  });
}
