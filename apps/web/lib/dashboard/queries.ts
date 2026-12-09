'use client';

import { useQuery } from '@tanstack/react-query';

import type {
  ApprovalCounts,
  DashboardAttention,
  DashboardOverview,
  MyDashboard,
} from '@point/shared';
import { ALL_BRANCHES } from '@point/ui';

import { api } from '../api/client';
import { dashboardKeys } from './dashboard.keys';

// The four dashboard reads (add-dashboards design D6 · P8.DSH.01 – 04 · owner DS10 ★): on open, every 5 minutes, on
// window focus, and on the realtime events of `dashboard-map.ts`. Never fresh, never persisted. `all` branches sends
// no `branch_id`: the answer then covers every branch each tile's own code reaches (P8.DSH.01).
const REFRESH_MS = 300_000;

const refresh = {
  staleTime: 0,
  refetchInterval: REFRESH_MS,
  refetchOnWindowFocus: true,
  retry: false,
} as const;

const branchParam = (branchId: string): string | undefined =>
  branchId === ALL_BRANCHES ? undefined : branchId;

const withBranch = (path: string, branchId: string | undefined): string =>
  branchId === undefined ? path : `${path}?branch_id=${encodeURIComponent(branchId)}`;

export function useDashboardOverview(branchId: string) {
  const branch = branchParam(branchId);
  return useQuery({
    queryKey: dashboardKeys.overview(branch),
    queryFn: () => api<DashboardOverview>(withBranch('/dashboard/overview', branch)),
    ...refresh,
  });
}

export function useDashboardAttention(branchId: string | undefined, enabled = true) {
  const branch = branchId === undefined ? undefined : branchParam(branchId);
  return useQuery({
    queryKey: dashboardKeys.attention(branch),
    queryFn: () => api<DashboardAttention>(withBranch('/dashboard/attention', branch)),
    enabled,
    ...refresh,
  });
}

export function useMyDashboard() {
  return useQuery({
    queryKey: dashboardKeys.me,
    queryFn: () => api<MyDashboard>('/dashboard/me'),
    ...refresh,
  });
}

/** `GET /v1/approvals/counts` (P8.DSH.04): the badge's `total` (owner DS9 ★). */
export function useApprovalCounts(enabled = true) {
  return useQuery({
    queryKey: dashboardKeys.approvals,
    queryFn: () => api<ApprovalCounts>('/approvals/counts'),
    enabled,
    ...refresh,
  });
}
