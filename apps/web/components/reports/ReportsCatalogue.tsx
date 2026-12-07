'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { ErrorState, PageHeader, Skeleton } from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { useConfiguredReports } from '../../lib/reports/access';
import { MainQueryState, RefusedPage } from '../../lib/session/main-query-state';

// /reports — the catalogue page (add-reports-sales spec "Reports appear in the navigation for holders of a report" ·
// AD-NAV-02 · AD-RPT-04 · RS1 ★): one card per report the caller holds, in AD-RPT-04 order, with its name and
// one-line description, each opening its screen. A caller who holds none (a Barber) gets the no-access page.
export function ReportsCatalogue() {
  const t = useTranslations('reports');
  const reports = useConfiguredReports();
  if (reports.isPending) return <Skeleton shape="card" />;
  if (reports.error !== null) {
    const problem = screenProblem(reports.error);
    return (
      <MainQueryState error={reports.error}>
        <ErrorState
          problem={{
            code: problem.code,
            ...(problem.request_id === '' ? {} : { request_id: problem.request_id }),
          }}
        />
      </MainQueryState>
    );
  }
  if (reports.items.length === 0) return <RefusedPage code="forbidden" />;
  return (
    <div className="grid w-full gap-6" data-testid="reports-catalogue">
      <title>{t('catalog.title')}</title>
      <PageHeader title={t('catalog.title')} />
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {reports.items.map((item) => (
          <li key={item.key}>
            <Link
              href={item.path}
              data-testid={`report-card-${item.key}`}
              className="flex h-full flex-col gap-1 rounded-md border border-border bg-card p-4 hover:bg-muted"
            >
              <span className="text-lg font-semibold">{t(`name.${item.key}`)}</span>
              <span className="text-sm text-muted-foreground">{t(`desc.${item.key}`)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
