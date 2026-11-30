'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { BranchHoursWeek, BranchHoursWriteBody, WebsiteOverview } from '@point/shared';

import { api } from '../api/client';
import { websiteKeys } from './website.keys';

// The Website screens' server state (AD-STATE-01 · AD-RT-02 · AD-WEB-01 · add-website-management design
// D15): the overview, a branch's hours week and its closures are never treated as fresh — loaded again on
// mount and on window focus (the realtime events of #6 are not delivered yet). Each own write
// invalidates the whole `website` key, so the overview's "Hours set" and next closure follow. No write
// is optimistic (CG-UI-08).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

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

/** P8.WEB.12 without tags — every page of the site is refreshed. */
export function useRevalidate() {
  return useMutation({
    mutationFn: () =>
      api<{ queued_tags: string[] }>('/website/revalidate', { method: 'POST', body: {} }),
  });
}
