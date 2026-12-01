'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import type { WebsiteOverview } from '@point/shared';
import {
  Button,
  DataText,
  EmptyState,
  ErrorState,
  FormAlert,
  PageHeader,
  Skeleton,
  toast,
} from '@point/ui';

import { WebsiteBranchRow } from '../../../../components/website/WebsiteBranchRow';
import { useWebsiteScreens } from '../../../../components/website/website-nav';
import { screenProblem } from '../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../lib/session/main-query-state';
import { useWebsiteAccess } from '../../../../lib/website/access';
import { useRevalidate, useWebsite } from '../../../../lib/website/queries';

// /website — Website › Overview (spec "The overview screen shows the site status and the manual refresh" ·
// AD-WEB-01 · AD-WEB-02 · AD-STATE-01 … 04 · AD-PERM-02 · design D15 · task 7.3): the site address
// (read-only), the three counts, each branch the user's grant covers with Public / Hidden, "Hours set" /
// "Hours not set" and the next closure, a link to each other section the user may open, and — with
// `actions.can_revalidate` — *Refresh the website now*, which answers "Refresh queued". Without a website
// code the 403 page; a failed first load shows the error state with Retry, a failed load in the background
// keeps what is shown. The page title is the screen's name (WCAG 2.4.2).

function Counts({ counts }: Readonly<{ counts: WebsiteOverview['counts'] }>) {
  const t = useTranslations('website.overview.counts');
  const rows = [
    ['public_branches', counts.public_branches],
    ['services_on_website', counts.services_on_website],
    ['public_team', counts.public_team],
  ] as const;
  return (
    <dl className="grid gap-3 sm:grid-cols-3" data-testid="website-counts">
      {rows.map(([key, value]) => (
        <div key={key} className="grid gap-1 rounded-md border border-border p-4">
          <dt className="text-sm text-muted-foreground">{t(key)}</dt>
          <dd className="font-numeric text-3xl font-bold" data-testid={`website-count-${key}`}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RefreshButton() {
  const t = useTranslations('website');
  const refresh = useRevalidate();
  const [refused, setRefused] = useState<ReturnType<typeof screenProblem> | null>(null);
  return (
    <div className="grid gap-2">
      {refused === null ? null : (
        <FormAlert problem={refused} data-testid="website-refresh-alert" />
      )}
      <div>
        <Button
          loading={refresh.isPending}
          data-testid="website-refresh"
          onClick={() => {
            setRefused(null);
            refresh.mutate(undefined, {
              onSuccess: () => toast.success(t('toast.refresh_queued')),
              onError: (error) => setRefused(screenProblem(error)),
            });
          }}
        >
          {t('overview.refresh')}
        </Button>
      </div>
    </div>
  );
}

export function OverviewScreen() {
  const t = useTranslations('website');
  const access = useWebsiteAccess();
  const sections = useWebsiteScreens().filter((screen) => screen.key !== 'overview');
  const overview = useWebsite(access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  const data = overview.data;
  let content;
  if (data === undefined && overview.isError) {
    const { code, request_id } = screenProblem(overview.error);
    content = (
      <MainQueryState error={overview.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => overview.refetch()}
        />
      </MainQueryState>
    );
  } else if (data === undefined) {
    content = (
      <div aria-busy="true" className="grid gap-3" data-testid="website-loading">
        <Skeleton shape="text" />
        <Skeleton shape="row" count={3} />
      </div>
    );
  } else {
    content = (
      <>
        <section className="grid gap-1">
          <h2 className="text-sm text-muted-foreground">{t('overview.address')}</h2>
          <p className="break-all font-semibold" data-testid="website-address">
            <DataText>{data.site_origin}</DataText>
          </p>
        </section>
        <Counts counts={data.counts} />
        <section aria-labelledby="website-branches-heading" className="grid gap-2">
          <h2 id="website-branches-heading" className="text-lg font-semibold">
            {t('nav.branches')}
          </h2>
          {data.branches.length === 0 ? (
            <EmptyState title={t('overview.no_branches')} />
          ) : (
            <ul
              className="grid divide-y divide-border rounded-md border border-border"
              data-testid="website-branches"
            >
              {data.branches.map((branch) => (
                <WebsiteBranchRow key={branch.id} branch={branch} />
              ))}
            </ul>
          )}
        </section>
        {sections.length === 0 ? null : (
          <nav
            aria-label={t('nav.title')}
            className="flex flex-wrap gap-3"
            data-testid="website-sections"
          >
            {sections.map((screen) => (
              <Link
                key={screen.key}
                href={screen.href}
                data-testid={`website-section-${screen.key}`}
                className="font-semibold text-primary underline"
              >
                {screen.label}
              </Link>
            ))}
          </nav>
        )}
        {data.actions.can_revalidate ? <RefreshButton /> : null}
      </>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="website-overview">
      <title>{t('nav.title')}</title>
      <PageHeader title={t('nav.title')} />
      {content}
    </div>
  );
}
