'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { localized } from '@point/shared';
import { DataText, ErrorState, PageHeader, Skeleton } from '@point/ui';

import { ClosuresSection } from '../../../../../../components/website/ClosuresSection';
import { HoursSection } from '../../../../../../components/website/HoursSection';
import { OnWebsiteCard } from '../../../../../../components/website/OnWebsiteCard';
import { WebsiteBranchStatus } from '../../../../../../components/website/WebsiteBranchStatus';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';
import { useWebsiteAccess } from '../../../../../../lib/website/access';
import { useWebsite } from '../../../../../../lib/website/queries';

// /website/branches/[id] — a branch on the website (spec "The branch screen keeps the public card, the
// weekly hours and the closures" · AD-WEB-01 / 02 · AD-STATE-01 … 04 · AD-PERM-02 · design D15 · task
// 7.4 / 7.5): *On the website*, the weekly hours and the closures. What the user may change comes from the
// overview's `branches[].editable` (`website.update` covering the branch — the API decides again on every
// write); a branch the overview does not list is outside the user's grant, so the page is the 403 page and
// no hours or closures request is made. The page title is the screen's name (WCAG 2.4.2).
export function WebsiteBranchScreen({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('website');
  const locale = useLocale() as Locale;
  const access = useWebsiteAccess();
  const overview = useWebsite(access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  if (overview.data === undefined && overview.isError) {
    const { code, request_id } = screenProblem(overview.error);
    return (
      <MainQueryState error={overview.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => overview.refetch()}
        />
      </MainQueryState>
    );
  }
  if (overview.data === undefined) {
    return (
      <div aria-busy="true" data-testid="website-branch-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  }
  const branch = overview.data.branches.find((row) => row.id === id);
  if (branch === undefined) return <RefusedPage code="forbidden" />;
  const siteOrigin = overview.data.site_origin;
  const name = localized(branch, 'name', locale);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-8" data-testid="website-branch">
      <title>{`${name} — ${t('nav.title')}`}</title>
      <PageHeader
        title={name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <DataText>{branch.code}</DataText>
            <WebsiteBranchStatus isPublic={branch.is_public} />
          </span>
        }
      />
      <OnWebsiteCard branch={branch} siteOrigin={siteOrigin} />
      <HoursSection
        branchId={branch.id}
        branchCode={branch.code}
        siteOrigin={siteOrigin}
        editable={branch.editable}
      />
      <ClosuresSection
        branchId={branch.id}
        branchCode={branch.code}
        siteOrigin={siteOrigin}
        editable={branch.editable}
      />
    </div>
  );
}
