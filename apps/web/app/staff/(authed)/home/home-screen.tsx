'use client';

import { useTranslations } from 'next-intl';

import { ALL_BRANCHES, ErrorState, PageHeader, Skeleton } from '@point/ui';

import { AttentionPanel } from '../../../../components/dashboard/AttentionPanel';
import { BranchDropdown } from '../../../../components/dashboard/BranchDropdown';
import { MyDay } from '../../../../components/dashboard/MyDay';
import { TileGrid } from '../../../../components/dashboard/TileGrid';
import { UpdatedAt } from '../../../../components/dashboard/UpdatedAt';
import { useHasAttention, useHomeVariant } from '../../../../lib/dashboard/access';
import { DASHBOARD_REALTIME_MAP } from '../../../../lib/dashboard/dashboard-map';
import { useDashboardOverview } from '../../../../lib/dashboard/queries';
import { screenProblem } from '../../../../lib/pos/problem';
import { useRealtime } from '../../../../lib/realtime/use-realtime';
import { useBranch } from '../../../../lib/session/branch';

// Home (add-dashboards design D6 · AD-DSH-01 – 04 · owner DS1 – DS3, DS5, DS6, DS10 ★): a user who holds a tile code sees
// the branch dropdown, the tiles and *Needs attention*; everyone else sees *My day* — with *Needs attention* under it when
// they hold a card code (★ lead 09/Dec/2026). The page says when it was computed and reads again on open, every 5 minutes,
// on focus and on the events of `dashboard-map.ts`.
export function HomeScreen() {
  const t = useTranslations('dashboard');
  const variant = useHomeVariant();
  const attention = useHasAttention();
  useRealtime(DASHBOARD_REALTIME_MAP);
  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4" data-testid="home">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {variant === 'overview' ? (
        <Overview />
      ) : (
        <>
          <MyDay />
          {attention ? <AttentionPanel branchId={undefined} /> : null}
        </>
      )}
    </div>
  );
}

function Overview() {
  const { branchId } = useBranch();
  const query = useDashboardOverview(branchId);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BranchDropdown />
        <UpdatedAt generatedAt={query.data?.generated_at} />
      </div>
      {query.data === undefined && query.isError ? (
        <ErrorState problem={screenProblem(query.error)} onRetry={() => query.refetch()} />
      ) : query.data === undefined ? (
        <Skeleton shape="tile" count={6} />
      ) : (
        <TileGrid tiles={query.data.tiles} />
      )}
      <AttentionPanel branchId={branchId === ALL_BRANCHES ? undefined : branchId} />
    </>
  );
}
