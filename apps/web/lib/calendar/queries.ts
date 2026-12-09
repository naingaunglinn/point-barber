'use client';

import {
  type QueryClient,
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';

import type { CalendarBookingsDto, EmployeePickDto, Roster } from '@point/shared';
import { plusDays } from '@point/shared';

import { api } from '../api/client';
import { type CalendarNamesParams, type CalendarParams, calendarKeys } from './calendar.keys';

// The calendar's server state (AD-PERF-03 · API-RT-02 · ADR-008 · add-booking-calendar design D4): without
// the realtime gateway the screen is kept fresh by loading again when it opens, when the window regains
// focus, when the network returns, after a drawer save (`calendarKeys.all`) and every 5 minutes while the page
// is visible. Nothing is optimistic; the old grid stays on screen during a refetch (AD-RT-01).

/** The safety-net interval of API-RT-02: 5 minutes. */
export const CALENDAR_REFETCH_MS = 300_000;

/** LIVE + 5 minutes — the policy of the feed and the roster. */
export const CALENDAR_LIVE = {
  staleTime: 0,
  refetchOnMount: 'always',
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  refetchInterval: CALENDAR_REFETCH_MS,
  refetchIntervalInBackground: false,
  placeholderData: keepPreviousData,
  retry: false,
} as const;

/** The names and the leave types change rarely: fresh for 5 minutes, loaded again on focus. */
export const CALENDAR_NAMES = {
  staleTime: CALENDAR_REFETCH_MS,
  refetchOnWindowFocus: true,
  retry: false,
} as const;

const target = (params: CalendarParams): URLSearchParams => {
  const query = new URLSearchParams();
  if (params.branch_id !== undefined) query.set('branch_id', params.branch_id);
  if (params.employee_id !== undefined) query.set('employee_id', params.employee_id);
  query.set('from', params.from);
  query.set('to', params.to);
  return query;
};

const feedQuery = (params: CalendarParams): string => {
  const query = target(params);
  if (params.include_cancelled === true) query.set('include_cancelled', 'true');
  return query.toString();
};

/** The options of one feed read; the same for `useQuery` and `prefetchQuery`. */
export const feedOptions = (params: CalendarParams) => ({
  queryKey: calendarKeys.bookings(params),
  queryFn: async () =>
    (await api<CalendarBookingsDto>(`/calendar/bookings?${feedQuery(params)}`)).items,
});

export const rosterOptions = (params: CalendarParams) => ({
  queryKey: calendarKeys.roster(params),
  queryFn: () => api<Roster>(`/schedule/shifts?${target(params).toString()}`),
});

/** P3.BKG.02 — the bookings of the range (LIVE + 5 minutes). */
export function useCalendarFeed(params: CalendarParams, enabled = true) {
  return useQuery({ ...feedOptions(params), ...CALENDAR_LIVE, enabled });
}

/** P2.SHF.01 — the shifts, closures and leave blocks of the same range (LIVE + 5 minutes). */
export function useCalendarRoster(params: CalendarParams, enabled = true) {
  return useQuery({ ...rosterOptions(params), ...CALENDAR_LIVE, enabled });
}

/** P1.EMP.09 — the employees of the branch on the date, for the column headers. */
export function useCalendarNames(params: CalendarNamesParams, enabled = true) {
  const query = new URLSearchParams();
  if (params.branch_id !== undefined) query.set('branch_id', params.branch_id);
  query.set('date', params.date);
  return useQuery({
    queryKey: calendarKeys.names(params),
    queryFn: async () =>
      (await api<{ items: EmployeePickDto[] }>(`/employees/pickable?${query.toString()}`)).items,
    ...CALENDAR_NAMES,
    enabled,
  });
}

/** The previous and the next day of a one-day view, prefetched for the swipe (design D4). */
export function prefetchAdjacentDays(client: QueryClient, params: CalendarParams): Promise<void[]> {
  const days = [plusDays(params.from, -1), plusDays(params.from, 1)];
  return Promise.all(
    days.flatMap((day) => {
      const next = { ...params, from: day, to: day };
      return [
        client.prefetchQuery({ ...feedOptions(next), staleTime: CALENDAR_REFETCH_MS }),
        client.prefetchQuery({ ...rosterOptions(next), staleTime: CALENDAR_REFETCH_MS }),
      ];
    }),
  );
}

/** Prefetches the days beside `params` once the day itself has loaded. */
export function usePrefetchAdjacentDays(params: CalendarParams, ready: boolean): void {
  const client = useQueryClient();
  const {
    branch_id: branchId,
    employee_id: employeeId,
    from,
    to,
    include_cancelled: cancelled,
  } = params;
  useEffect(() => {
    if (!ready) return;
    void prefetchAdjacentDays(client, {
      from,
      to,
      ...(branchId === undefined ? {} : { branch_id: branchId }),
      ...(employeeId === undefined ? {} : { employee_id: employeeId }),
      ...(cancelled === undefined ? {} : { include_cancelled: cancelled }),
    });
  }, [client, ready, branchId, employeeId, from, to, cancelled]);
}
