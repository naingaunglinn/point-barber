'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import {
  type TransferDirection,
  type TransferFlag,
  type TransferListItem,
  StockTransferStatus,
  TRANSFER_DIRECTIONS,
  TRANSFER_FLAGS,
} from '@point/shared';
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
  filterFromSearch,
  useGuardedRouter,
} from '@point/ui';

import { ChipToggle } from '../../../../../components/stock/ChipToggle';
import { TransferStatusCell } from '../../../../../components/transfers/TransferStatusCell';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { useTransferAccess } from '../../../../../lib/transfers/access';
import { useTransfers } from '../../../../../lib/transfers/queries';
import { TRANSFERS_REALTIME_MAP } from '../../../../../lib/transfers/transfers-map';
import { useBranchName } from '../../../../../lib/transfers/use-names';

// /stock/transfers — Transfers (add-stock-transfers spec "The transfers screens" · AD-STK-04 · AD-CMP-05 ·
// AD-LIST-01 / 05 · AD-NAV-02 · design D11): the transfers with a branch in the caller's scope — route
// ("Point 1.0 → Point 3.0"), receiver (a name or "All branch staff"), lines, sent and received quantities,
// the status badge with "Short N" / "Over N" — as a table from 768 px and as cards below it, 25 at a time.
// Filters, all kept in the address: the status chips (Draft, In transit and Received on open; Cancelled
// only when pressed), the date range, the direction relative to the branch chip (In / Out / Any) and the flag.
// *New transfer* only with `transfer.create` at a branch. Without a transfer code the forbidden page.

const NOTHING = '–';
const STATUSES = [
  StockTransferStatus.DRAFT,
  StockTransferStatus.SENT,
  StockTransferStatus.RECEIVED,
  StockTransferStatus.CANCELLED,
] as const;

/** A card: the route, then the receiver and lines, the quantities and the status (AD-LIST-02 — 1 to 4). */
function cardFields(...fields: readonly [ReactNode, ReactNode, ReactNode, ReactNode]): CardFields {
  return fields;
}

const isDirection = (value: string | null): value is TransferDirection =>
  TRANSFER_DIRECTIONS.some((direction) => direction === value);
const isFlag = (value: string | null): value is TransferFlag =>
  TRANSFER_FLAGS.some((flag) => flag === value);

function TransfersList() {
  const t = useTranslations('transfers');
  useRealtime(TRANSFERS_REALTIME_MAP);
  const search = useSearchParams();
  const router = useGuardedRouter();
  const access = useTransferAccess();
  const me = useMe().data;
  const { branchId } = useBranch();
  const branchName = useBranchName();
  const [filter, setFilter] = useState<FilterValue>(() => filterFromSearch(search));
  const [direction, setDirection] = useState<TransferDirection>(() => {
    const value = search.get('direction');
    return isDirection(value) ? value : 'any';
  });
  const [flag, setFlag] = useState<TransferFlag | undefined>(() => {
    const value = search.get('flag');
    return isFlag(value) ? value : undefined;
  });

  // The direction and the flag in the address (AD-LIST-05), next to the FilterBar's own members.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete('direction');
    params.delete('flag');
    if (direction !== 'any') params.set('direction', direction);
    if (flag !== undefined) params.set('flag', flag);
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [direction, flag]);

  const list = useTransfers({
    status: filter.status ?? [],
    branchId: branchId === ALL_BRANCHES ? undefined : branchId,
    direction,
    from: filter.from,
    to: filter.to,
    flag,
  });

  const receiverOf = (item: TransferListItem) =>
    item.receiver_employee?.display_name ?? t('receiver.all');
  const routeOf = (item: TransferListItem) =>
    t('route', { from: branchName(item.from_branch_id), to: branchName(item.to_branch_id) });
  const receivedOf = (item: TransferListItem) =>
    item.quantity_received === null ? NOTHING : String(item.quantity_received);

  const columns: readonly DataTableColumn<TransferListItem>[] = [
    {
      key: 'route',
      header: t('column.route'),
      kind: 'custom',
      render: (item) => <span className="font-semibold">{routeOf(item)}</span>,
    },
    { key: 'receiver', header: t('column.receiver'), kind: 'text', value: receiverOf },
    { key: 'lines', header: t('column.lines'), kind: 'qty', value: (item) => item.line_count },
    { key: 'sent', header: t('column.sent'), kind: 'qty', value: (item) => item.quantity_sent },
    {
      key: 'received',
      header: t('column.received'),
      kind: 'custom',
      render: (item) => <span className="tabular-nums">{receivedOf(item)}</span>,
    },
    {
      key: 'status',
      header: t('column.status'),
      kind: 'custom',
      render: (item) => <TransferStatusCell item={item} />,
    },
  ];

  const filtered =
    (filter.status ?? []).length > 0 ||
    filter.from !== undefined ||
    direction !== 'any' ||
    flag !== undefined;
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
          onRowPress={(item) => router.push(`/stock/transfers/${item.id}`)}
          card={(item) => ({
            fields: cardFields(
              <span key="route" data-testid={`transfer-row-${item.id}`}>
                {routeOf(item)}
              </span>,
              <span key="receiver">
                {item.line_count === 1
                  ? t('card.receiverOne', { receiver: receiverOf(item) })
                  : t('card.receiverMany', { receiver: receiverOf(item), count: item.line_count })}
              </span>,
              <span key="quantity" className="tabular-nums">
                {t('card.quantities', { sent: item.quantity_sent, received: receivedOf(item) })}
              </span>,
              <TransferStatusCell key="status" item={item} />,
            ),
          })}
          userId={me?.user.id ?? ''}
          storageKey="stock-transfers"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="stock-transfers">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        {...(access.canCreateAny
          ? {
              primary: {
                label: t('new'),
                onPress: () => router.push('/stock/transfers/new'),
                testId: 'transfer-new',
              },
            }
          : {})}
        filterBar={
          <div className="flex flex-col gap-3">
            <FilterBar
              value={filter}
              onChange={setFilter}
              statuses={{ table: 'stock_transfers', codes: STATUSES }}
            />
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label={t('filter.direction.label')}
            >
              {TRANSFER_DIRECTIONS.map((value) => (
                <ChipToggle
                  key={value}
                  pressed={direction === value}
                  onPress={() => setDirection(value)}
                  testId={`transfers-direction-${value}`}
                >
                  {t(`filter.direction.${value}`)}
                </ChipToggle>
              ))}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('filter.flag.label')}>
              {TRANSFER_FLAGS.map((value) => (
                <ChipToggle
                  key={value}
                  pressed={flag === value}
                  onPress={() => setFlag(flag === value ? undefined : value)}
                  testId={`transfers-flag-${value}`}
                >
                  {t(`filter.flag.${value}`)}
                </ChipToggle>
              ))}
            </div>
          </div>
        }
      />
      {content}
    </div>
  );
}

/** The page: without a transfer code the forbidden page, and no request is made. */
export function TransfersScreen() {
  const access = useTransferAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <TransfersList />;
}
