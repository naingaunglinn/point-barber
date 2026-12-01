'use client';

import { useTranslations } from 'next-intl';

import { EmptyState, ErrorState, PageHeader, Skeleton } from '@point/ui';

import { WebsiteBranchRow } from '../../../../../components/website/WebsiteBranchRow';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useWebsiteAccess } from '../../../../../lib/website/access';
import { useWebsite } from '../../../../../lib/website/queries';

// /website/branches — Website › Branches (AD-WEB-02 · AD-STATE-01 … 04 · AD-PERM-02 · design D15 · task
// 7.4): the branches of the user's `website.*` grant, from the overview (P8.WEB.01), each opening its
// branch screen. Without a website code the 403 page; a failed first load shows the error state.
export function WebsiteBranchesScreen() {
  const t = useTranslations('website');
  const access = useWebsiteAccess();
  const overview = useWebsite(access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  let content;
  if (overview.data === undefined && overview.isError) {
    const { code, request_id } = screenProblem(overview.error);
    content = (
      <MainQueryState error={overview.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => overview.refetch()}
        />
      </MainQueryState>
    );
  } else if (overview.data === undefined) {
    content = (
      <div aria-busy="true" data-testid="website-branches-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  } else if (overview.data.branches.length === 0) {
    content = <EmptyState title={t('branches.empty')} />;
  } else {
    content = (
      <ul
        className="grid divide-y divide-border rounded-md border border-border"
        data-testid="website-branches"
      >
        {overview.data.branches.map((branch) => (
          <WebsiteBranchRow key={branch.id} branch={branch} />
        ))}
      </ul>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="website-branches-screen">
      <title>{t('nav.branches')}</title>
      <PageHeader title={t('nav.branches')} />
      {content}
    </div>
  );
}
