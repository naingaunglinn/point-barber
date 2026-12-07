'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { type StockCountListItem, StockCountStatus, formatDateTime } from '@point/shared';
import {
  ALL_BRANCHES,
  type CardFields,
  DataTable,
  type DataTableColumn,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  PageHeader,
  Pagination,
  StatusBadge,
  filterFromSearch,
  useGuardedRouter,
} from '@point/ui';

import { StartCountDialog } from '../../../../../components/counts/StartCountDialog';
import { useCountAccess } from '../../../../../lib/counts/access';
import { COUNTS_REALTIME_MAP } from '../../../../../lib/counts/counts-map';
import { useCounts } from '../../../../../lib/counts/queries';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { useBranchName } from '../../../../../lib/transfers/use-names';

// /stock/counts — Stock counts (add-stock-counts spec "The Stock counts screen lists the counts and starts one" ·
// AD-STK-05 · AD-LIST-01 / 02 / 05 · AD-NAV-02 · AD-PERM-02 · design D13 · task 6.2): the counts of the branch of
// the switcher — started (date and person), the status badge, the progress "18 / 24 counted" and, for a POSTED
// count, the number of differences — as a table from 768 px and as cards below it, 25 at a time, newest first.
// Filters, both kept in the address: the status chips (In progress, Posted, Cancelled) and the date range.
// *Start count* only with `stock.count` at the chosen branch (with "All branches" no branch is chosen, so none).
// Without a stock code the forbidden page.

const STATUSES = [
  StockCountStatus.IN_PROGRESS,
  StockCountStatus.POSTED,
  StockCountStatus.CANCELLED,
] as const;

/** A card: the start, the status, the progress and the differences (AD-LIST-02 — 1 to 4). */
function cardFields(...fields: readonly [ReactNode, ReactNode, ReactNode, ReactNode]): CardFields {
  return fields;
}

function CountsList() {
  const t = useTranslations('stock.counts');
  useRealtime(COUNTS_REALTIME_MAP);
  const tBranch = useTranslations('stock.levels.column');
  const search = useSearchParams();
  const router = useGuardedRouter();
  const access = useCountAccess();
  const me = useMe().data;
  const { branchId } = useBranch();
  const branchName = useBranchName();
  const [filter, setFilter] = useState<FilterValue>(() => filterFromSearch(search));
  const [starting, setStarting] = useState(false);
  const allBranches = branchId === ALL_BRANCHES;

  const list = useCounts({
    status: filter.status ?? [],
    branchId: allBranches ? undefined : branchId,
    from: filter.from,
    to: filter.to,
  });

  const startedOf = (item: StockCountListItem) =>
    t('started', {
      time: formatDateTime(item.started_at, { locale: 'en' }),
      name: item.started_by.display_name,
    });
  const progressOf = (item: StockCountListItem) =>
    t('progress', { counted: item.progress.counted, total: item.progress.total });
  const differencesOf = (item: StockCountListItem) => {
    if (item.status !== StockCountStatus.POSTED || item.different_count === null) return '–';
    return item.different_count === 0
      ? t('noDifferences')
      : t('differences', { count: item.different_count });
  };

  const columns: readonly DataTableColumn<StockCountListItem>[] = [
    {
      key: 'started',
      header: t('column.started'),
      kind: 'custom',
      render: (item) => <span className="font-semibold">{startedOf(item)}</span>,
    },
    ...(allBranches
      ? [
          {
            key: 'branch',
            header: tBranch('branch'),
            kind: 'text' as const,
            value: (item: StockCountListItem) => branchName(item.branch_id),
          },
        ]
      : []),
    {
      key: 'status',
      header: t('column.status'),
      kind: 'custom',
      render: (item) => <StatusBadge table="stock_counts" code={item.status} />,
    },
    { key: 'progress', header: t('column.progress'), kind: 'text', value: progressOf },
    { key: 'differences', header: t('column.differences'), kind: 'text', value: differencesOf },
  ];

  const filtered = (filter.status ?? []).length > 0 || filter.from !== undefined;
  let content;
  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={list.retry}
        />
      </MainQueryState>
    );
  } else if (!list.loading && list.items.length === 0) {
    content = <EmptyState title={filtered ? t('emptySearch') : t('empty')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(item) => item.id}
          onRowPress={(item) => router.push(`/stock/counts/${item.id}`)}
          card={(item) => ({
            fields: cardFields(
              <span key="started" data-testid={`count-row-${item.id}`}>
                {startedOf(item)}
              </span>,
              <StatusBadge key="status" table="stock_counts" code={item.status} />,
              <span key="progress" className="tabular-nums">
                {progressOf(item)}
              </span>,
              <span key="differences">{differencesOf(item)}</span>,
            ),
          })}
          userId={me?.user.id ?? ''}
          storageKey="stock-counts"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="stock-counts">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        {...(!allBranches && access.canCount(branchId)
          ? {
              primary: {
                label: t('start'),
                onPress: () => setStarting(true),
                testId: 'count-start',
              },
            }
          : {})}
        filterBar={
          <FilterBar
            value={filter}
            onChange={setFilter}
            statuses={{ table: 'stock_counts', codes: STATUSES }}
          />
        }
      />
      {content}
      {starting ? (
        <StartCountDialog
          branchId={branchId}
          onClose={() => setStarting(false)}
          onStarted={(id) => {
            setStarting(false);
            router.push(`/stock/counts/${id}`);
          }}
        />
      ) : null}
    </div>
  );
}

/** The page: without a stock code the forbidden page, and no request is made. */
export function CountsScreen() {
  const access = useCountAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <CountsList />;
}
