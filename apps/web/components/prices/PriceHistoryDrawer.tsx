'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useEffect, useRef } from 'react';

import { type Mmk, formatDate, moneyFromWire } from '@point/shared';
import {
  DataText,
  Drawer,
  EmptyState,
  ErrorState,
  MoneyText,
  Skeleton,
  useFormat,
} from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { priceKeys } from '../../lib/prices/prices.keys';
import { fetchPriceHistory, type PriceLocation } from '../../lib/prices/queries';

// The history of one price cell (P2.PRC.03 · D-SVC-08 · AD-CMP-08 · add-service-prices design D9): the rows of
// the cell newest first, a withdrawn row marked, the next page when the end of the list scrolls into view.
// The branch cell is the key with no employee. Rows are never edited here.

export interface HistoryKey {
  readonly variantId: string | null;
  readonly employeeId: string | null;
}

export interface PriceHistoryDrawerProps {
  readonly serviceId: string;
  readonly branchId: string;
  readonly location: PriceLocation;
  /** The cell to show; null closes the drawer. */
  readonly cell: HistoryKey | null;
  /** The name of the cell — the service, the variant or the barber. */
  readonly title: string;
  readonly onClose: () => void;
}

const PAGE = 25;

export function PriceHistoryDrawer(props: PriceHistoryDrawerProps) {
  const { serviceId, branchId, location, cell, title, onClose } = props;
  const t = useTranslations('prices');
  const { locale } = useFormat('PriceHistoryDrawer');
  const open = cell !== null;
  const variantId = cell?.variantId ?? null;
  const employeeId = cell?.employeeId ?? null;
  const history = useInfiniteQuery({
    queryKey: priceKeys.history(serviceId, branchId, location, variantId, employeeId),
    queryFn: ({ pageParam }) =>
      fetchPriceHistory(
        serviceId,
        { branchId, location, variantId, employeeId },
        { limit: PAGE, cursor: pageParam },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    enabled: open,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const rows = history.data?.pages.flatMap((page) => page.items) ?? [];
  // The branch cell has no barber: rows with an employee are another cell of the same variant.
  const own = rows.filter((row) => (row.employee_id ?? null) === employeeId);

  const end = useRef<HTMLDivElement | null>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = history;
  useEffect(() => {
    const node = end.current;
    if (node === null || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && hasNextPage && !isFetchingNextPage) {
        void fetchNextPage();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, own.length]);

  let body;
  if (history.data === undefined && history.isError) {
    const { code, request_id } = screenProblem(history.error);
    body = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => history.refetch()}
      />
    );
  } else if (history.data === undefined) {
    body = <Skeleton shape="row" count={3} />;
  } else if (own.length === 0) {
    body = <EmptyState title={t('history.empty')} />;
  } else {
    body = (
      <ul className="flex flex-col divide-y divide-border" data-testid="price-history">
        {own.map((row) => (
          <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
            <span className="flex flex-col">
              <MoneyText amount={moneyFromWire(row.price_amount) as Mmk} />
              <span className="text-sm text-muted-foreground">
                {row.effective_to === null
                  ? t('history.from', { date: formatDate(row.effective_from, { locale }) })
                  : t('history.range', {
                      from: formatDate(row.effective_from, { locale }),
                      to: formatDate(row.effective_to, { locale }),
                    })}
              </span>
            </span>
            {row.archived_at === null ? null : (
              <span className="rounded-md bg-muted px-2 py-0.5 text-sm text-muted-foreground">
                {t('history.withdrawn')}
              </span>
            )}
          </li>
        ))}
      </ul>
    );
  }

  return (
    <Drawer
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title={t('history.title')}
    >
      <p className="mb-3 font-semibold">
        <DataText>{title}</DataText>
      </p>
      {body}
      <div ref={end} aria-hidden />
    </Drawer>
  );
}
