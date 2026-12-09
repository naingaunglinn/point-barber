'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import {
  REPORT_SLUG,
  type ReportCatalogItem,
  type ReportKey,
  type ReportResult,
  type ReportTable,
  reportCatalogSchema,
  reportResultSchema,
} from '@point/shared';

import { api } from '../api/client';
import { reportKeys } from './reports.keys';

// The report screens' server state (add-reports-sales design D14 · AD-STATE-01): reports are on demand, so a
// result is loaded again when its screen opens and when the window gets focus — never by a realtime event. An
// answer is parsed by the strict response schema, so the screens only ever see the shape the API promises.
// A new query keeps the last result on screen while it loads (the refusals of AD-RPT-01 keep the previous
// result too).

const LIVE = { staleTime: 0, refetchOnMount: 'always', refetchOnWindowFocus: true } as const;

/** P8.RPT.01 — the reports the caller holds a code for, in AD-RPT-04 order. */
export function useReportCatalog() {
  return useQuery({
    queryKey: reportKeys.catalog,
    queryFn: async (): Promise<readonly ReportCatalogItem[]> =>
      reportCatalogSchema.parse(await api<unknown>('/reports')).items,
    ...LIVE,
  });
}

/** P8.RPT.02 – .11 — one report for a query string (`from=…&to=…&branch_id=…`). */
export function useReport(key: ReportKey, query: string) {
  return useQuery({
    queryKey: reportKeys.report(key, query),
    queryFn: async (): Promise<ReportResult> =>
      reportResultSchema.parse(await api<unknown>(`/reports/${REPORT_SLUG[key]}?${query}`)),
    placeholderData: keepPreviousData,
    ...LIVE,
  });
}

/** The most pages one pivot follows (100 rows each): 12 months of 8 employees is one page. */
const MAX_REST_PAGES = 20;

/**
 * The rows after the first page of a detail table, followed by their cursors to the end — for a screen that needs
 * every row at once (⑦'s month columns: a month's figure that sits on a later page is not "—"). Nothing is asked
 * while the first page is also the last.
 */
export function useRestOfDetail(key: ReportKey, query: string, first: ReportTable) {
  const cursor = first.next_cursor;
  return useQuery({
    queryKey: reportKeys.rest(key, query, cursor ?? ''),
    enabled: cursor !== null,
    queryFn: async (): Promise<readonly Record<string, unknown>[]> => {
      const rows: Record<string, unknown>[] = [];
      let next: string | null = cursor;
      for (let page = 0; next !== null && page < MAX_REST_PAGES; page += 1) {
        const params = new URLSearchParams(query);
        params.set('limit', '100');
        params.set('cursor', next);
        const answer = reportResultSchema.parse(
          await api<unknown>(`/reports/${REPORT_SLUG[key]}?${params.toString()}`),
        );
        rows.push(...(answer.detail?.rows ?? []));
        next = answer.detail?.next_cursor ?? null;
      }
      return rows;
    },
    ...LIVE,
  });
}
