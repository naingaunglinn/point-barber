'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import { type ProductPick, type StockMovement, localized } from '@point/shared';
import {
  ALL_BRANCHES,
  DataText,
  DateText,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
} from '@point/ui';

import { ProductPicker } from '../../../../../components/stock/ProductPicker';
import { UsageSheet } from '../../../../../components/stock/UsageSheet';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { STOCK_REALTIME_MAP } from '../../../../../lib/stock/stock-map';
import { useBranch } from '../../../../../lib/session/branch';
import { RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { useStockAccess } from '../../../../../lib/stock/access';
import { quantityText } from '../../../../../lib/stock/format';
import { useMyUsages } from '../../../../../lib/stock/queries';

// /stock/usage — Usage (add-stock-levels-usage spec "The Usage screen records a bottle in three taps and checks a
// lost reply" · AD-STK-05 · AD-LAY-06 · design D9 · D14): mobile first. The usage picker list — the barber's
// recent products on top with *Recent*, shop use before sold, search — and a tap on a product opens the sheet
// with *Save*: Usage → product → Save, three taps. Below the list, *My recent usage* (P6.STK.06): the barber's
// own usages of the last 30 days, newest first. There is no undo — a manager corrects with an adjustment.
// Without `stock.usage` the forbidden page.

function RecentUsages() {
  const t = useTranslations('stock.usage.recent');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const usages = useMyUsages();
  let content;
  if (usages.data === undefined && usages.isError) {
    const { code, request_id } = screenProblem(usages.error);
    content = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => void usages.refetch()}
      />
    );
  } else if (usages.data === undefined) {
    content = <Skeleton shape="row" />;
  } else if (usages.data.length === 0) {
    content = <EmptyState title={t('empty')} />;
  } else {
    content = (
      <ul
        className="grid divide-y divide-border rounded-md border border-border"
        data-testid="my-usages"
      >
        {usages.data.map((usage: StockMovement) => (
          <li
            key={usage.id}
            className="flex items-center justify-between gap-3 p-3"
            data-testid={`my-usage-${usage.id}`}
          >
            <span className="grid min-w-0 gap-0.5">
              <span className="font-semibold break-words">
                <DataText>{localized(usage.product, 'name', locale)}</DataText>
              </span>
              <span className="text-sm text-muted-foreground">
                <DateText value={usage.occurred_at} mode="datetime" />
              </span>
            </span>
            <span className="tabular-nums text-end font-semibold">
              {quantityText(usage.quantity_delta)}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <section className="grid gap-3" aria-labelledby="my-usage-heading">
      <h2 id="my-usage-heading" className="text-lg font-semibold">
        {t('title')}
      </h2>
      {content}
    </section>
  );
}

function UsageContent() {
  const t = useTranslations('stock.usage');
  useRealtime(STOCK_REALTIME_MAP);
  const tPicker = useTranslations('stock.picker');
  const me = useMe().data;
  const { branchId, startBranch } = useBranch();
  const [picked, setPicked] = useState<ProductPick | null>(null);
  // The list shows the quantities of one branch: the chip's, else the start branch. Which branch the usage
  // is recorded at is the server's decision (P6-RULE-06) — the request carries none.
  const shown = branchId === ALL_BRANCHES ? undefined : branchId;
  const listBranch = shown ?? startBranch?.id ?? me?.branches_in_scope[0]?.id;

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="stock-usage">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {listBranch === undefined ? (
        <EmptyState title={tPicker('empty')} />
      ) : (
        <ProductPicker branchId={listBranch} purpose="usage" onPick={setPicked} />
      )}
      <RecentUsages />
      {picked === null ? null : <UsageSheet product={picked} onClose={() => setPicked(null)} />}
    </div>
  );
}

/** The page: without `stock.usage` the forbidden page, and no request is made. */
export function UsageScreen() {
  const access = useStockAccess();
  if (!access.usage) return <RefusedPage code="forbidden" />;
  return <UsageContent />;
}
