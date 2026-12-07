'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ArchiveRequestBody,
  BookingQr,
  BranchClosure,
  BranchHoursWeek,
  BranchHoursWriteBody,
  ClosureCreateBody,
  ClosureResult,
  ClosureUpdateBody,
  CursorPage,
  TeamProfile,
  WebsiteOverview,
} from '@point/shared';

import { api } from '../api/client';
import { websiteKeys } from './website.keys';

// The Website screens' server state (AD-STATE-01 · AD-RT-02 · AD-WEB-01 · add-website-management design
// D15): the overview, a branch's hours week and its closures are never treated as fresh — loaded again on
// mount and on window focus (the realtime events of #6 are not delivered yet). Each own write
// invalidates the whole `website` key, so the overview's "Hours set" and next closure follow. No write
// is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** The oldest date of the closure list "Show past and deleted" (a `from` makes the list bounded). */
export const FROM_THE_START = '2000-01-01';

/**
 * P8.WEB.01 — the site address, the content, the caller's branches, the counts and the actions. `enabled` is
 * false for a user with no website code: the screen shows the 403 page and asks for nothing.
 */
export function useWebsite(enabled = true) {
  return useQuery({
    queryKey: websiteKeys.overview,
    queryFn: () => api<WebsiteOverview>('/website'),
    enabled,
    ...LIVE,
    retry: false,
  });
}

/** P8.WEB.03 — one branch's week; `enabled` is false when the overview does not list the branch. */
export function useHours(branchId: string, enabled: boolean) {
  return useQuery({
    queryKey: websiteKeys.hours(branchId),
    queryFn: () => api<BranchHoursWeek>(`/website/branches/${branchId}/hours`),
    enabled,
    ...LIVE,
    retry: false,
  });
}

/** P8.WEB.04 — the whole week and the `updated_at` it loaded (API-IDEM-04). */
export function useSaveHours(branchId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: BranchHoursWriteBody) =>
      api<BranchHoursWeek>(`/website/branches/${branchId}/hours`, { method: 'PUT', body }),
    onSuccess: async (week) => {
      client.setQueryData(websiteKeys.hours(branchId), week);
      await client.invalidateQueries({ queryKey: websiteKeys.all });
    },
  });
}

/**
 * P8.WEB.05 — a branch's closures: the current and upcoming ones, or — with `all` — the past and the
 * deleted too (`include_archived` and a `from` that reaches back; the default list starts today).
 */
export function useClosures(branchId: string, all: boolean, enabled: boolean) {
  const query = new URLSearchParams({ branch_id: branchId, limit: '100' });
  if (all) {
    query.set('include_archived', 'true');
    query.set('from', FROM_THE_START);
  }
  return useQuery({
    queryKey: websiteKeys.closures(branchId, all),
    queryFn: async () =>
      (await api<CursorPage<BranchClosure>>(`/website/closures?${query.toString()}`)).items,
    enabled,
    ...LIVE,
    retry: false,
  });
}

function useClosureWrite<Body, Result>(request: (body: Body) => Promise<Result>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSuccess: () => client.invalidateQueries({ queryKey: websiteKeys.all }),
  });
}

/** P8.WEB.06 — 201 with the closure and the bookings inside it. */
export function useCreateClosure() {
  return useClosureWrite((body: ClosureCreateBody) =>
    api<ClosureResult>('/website/closures', { method: 'POST', body }),
  );
}

/** P8.WEB.07 — the changed members and the `updated_at` last read. */
export function useUpdateClosure(id: string) {
  return useClosureWrite((body: ClosureUpdateBody) =>
    api<ClosureResult>(`/website/closures/${id}`, { method: 'PATCH', body }),
  );
}

/** P8.WEB.08 — delete = archive. */
export function useArchiveClosure(id: string) {
  return useClosureWrite((body: ArchiveRequestBody) =>
    api<BranchClosure>(`/website/closures/${id}/archive`, { method: 'POST', body }),
  );
}

/** P8.WEB.12 without tags — every page of the site is refreshed. */
export function useRevalidate() {
  return useMutation({
    mutationFn: () =>
      api<{ queued_tags: string[] }>('/website/revalidate', { method: 'POST', body: {} }),
  });
}

/** P8.WEB.09 — every active employee's public profile; `enabled` is false for a user with no website code. */
export function useTeam(enabled = true) {
  return useQuery({
    queryKey: websiteKeys.team,
    queryFn: async () => (await api<{ items: TeamProfile[] }>('/website/team')).items,
    enabled,
    ...LIVE,
    retry: false,
  });
}

/** P8.WEB.11 — a branch's booking link; the code itself is drawn in the browser from `url`. */
export function useBookingQr(branchId: string) {
  return useQuery({
    queryKey: websiteKeys.qr(branchId),
    queryFn: () => api<BookingQr>(`/website/booking-qr/${branchId}`),
    ...LIVE,
    retry: false,
  });
}
