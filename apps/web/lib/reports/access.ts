'use client';

import type { ReportCatalogItem } from '@point/shared';

import { REPORT_CONFIGS } from './config';
import { useReportCatalog } from './queries';

// Who reaches the Reports screens (add-reports-sales spec "Reports appear in the navigation for holders of a report" ·
// AD-NAV-02 · RS1 ★): the reports P8.RPT.01 returns to the caller — each already filtered by the report's code at
// the API — that have a screen in this build. *Reports* is in the navigation when at least one is left; a caller who
// holds none (a Barber) has no item, and `/reports` is the no-access page.
export function useConfiguredReports(): {
  readonly isPending: boolean;
  readonly error: unknown;
  readonly items: readonly ReportCatalogItem[];
} {
  const catalogue = useReportCatalog();
  return {
    isPending: catalogue.isPending,
    error: catalogue.error,
    items: (catalogue.data ?? []).filter((item) => REPORT_CONFIGS[item.key] !== undefined),
  };
}

/** `true` once the catalogue holds a report with a screen. */
export function useHasReports(): boolean {
  return useConfiguredReports().items.length > 0;
}
