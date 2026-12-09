'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import type { AuditEvent, AuditEventList } from '@point/shared';

import { api } from '../api/client';
import { auditKeys } from './audit.keys';

// The server state of the audit screens (add-audit-log-screen design D8 · AD-STATE-01): P8.AUD.01 read 25 at a
// time with the cursor (*Load more* keeps the pages already read), P8.AUD.02 for one row. Nothing here writes.

export const AUDIT_PAGE = 25;

/** The filters of P8.AUD.01 the screens use; business dates `YYYY-MM-DD`. */
export interface AuditFilter {
  readonly entityType?: string;
  readonly entityId?: string;
  readonly actorUserId?: string;
  readonly branchIds?: readonly string[];
  readonly sources?: readonly number[];
  readonly from?: string;
  readonly to?: string;
}

export function auditListPath(filter: AuditFilter, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filter.entityType !== undefined) query.set('entity_type', filter.entityType);
  if (filter.entityId !== undefined) query.set('entity_id', filter.entityId);
  if (filter.actorUserId !== undefined) query.set('actor_user_id', filter.actorUserId);
  for (const id of filter.branchIds ?? []) query.append('branch_id', id);
  for (const source of filter.sources ?? []) query.append('source', String(source));
  if (filter.from !== undefined) query.set('from', filter.from);
  if (filter.to !== undefined) query.set('to', filter.to);
  query.set('limit', String(AUDIT_PAGE));
  if (cursor !== null) query.set('cursor', cursor);
  return `/audit-events?${query.toString()}`;
}

/** P8.AUD.01 — newest first; a changed filter starts again from the first page. */
export function useAuditEvents(filter: AuditFilter, enabled = true) {
  return useInfiniteQuery({
    queryKey: auditKeys.list(filter),
    queryFn: ({ pageParam }) => api<AuditEventList>(auditListPath(filter, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
    enabled,
  });
}

/** P8.AUD.02 — one row with its changes, images and the visible rows of the same request. */
export function useAuditEvent(id: string | null) {
  return useQuery({
    queryKey: auditKeys.event(id ?? ''),
    queryFn: () => api<AuditEvent>(`/audit-events/${id ?? ''}`),
    enabled: id !== null,
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  });
}
