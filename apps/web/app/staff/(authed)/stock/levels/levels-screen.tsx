'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import { type StockLevel, StockState, localized } from '@point/shared';
import {
  ALL_BRANCHES,
  type CardFields,
  Button,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FlagChip,
  PageHeader,
  Pagination,
  SearchInput,
  Switch,
} from '@point/ui';

import { AdjustmentDialog } from '../../../../../components/stock/AdjustmentDialog';
import { ChipToggle } from '../../../../../components/stock/ChipToggle';
import { ThresholdDialog } from '../../../../../components/stock/ThresholdDialog';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { STOCK_REALTIME_MAP } from '../../../../../lib/stock/stock-map';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useBranch } from '../../../../../lib/session/branch';
import { useMe } from '../../../../../lib/session/use-me';
import { useStockAccess } from '../../../../../lib/stock/access';
import { quantityText } from '../../../../../lib/stock/format';
import { useProductCategories, useStockLevels } from '../../../../../lib/stock/queries';

// /stock/levels — Stock levels (add-stock-levels-usage spec "The Stock levels screen shows quantities with
// their flags and the manager's actions" · AD-STK-01 · AD-CMP-06 · AD-LIST-01 / 05 / 06 · AD-PERM-02 · design
// D14): the branch of the branch chip (All branches lists the existing rows of every branch in scope); the
// search "Name or SKU", the state chips Negative · Low · OK, Sold / Shop use, the category and "Hide zero",
// all kept in the address; from 768 px a table — product, quantity (right-aligned tabular digits with the
// flag *Negative stock* or *Low stock*), the effective threshold (marked *Branch* when overridden) and the
// incoming quantity — below it one card per row; 25 rows at a time. *Set threshold* only with `stock.update`
// and *Adjust* only with `stock.adjust` for the row's branch. `?branch=&product=` (the notification link)
// switches the chip to that branch and shows that product only. Without a stock code the forbidden page.

const SEARCH_DELAY_MS = 300;
const NOTHING = '–';
const STATES = [StockState.NEGATIVE, StockState.LOW, StockState.OK] as const;

/** A card: product, then quantity, threshold and the actions that exist (AD-LIST-02 — 1 to 4). */
function cardFields(first: ReactNode, rest: readonly ReactNode[]): CardFields {
  const [second, third, fourth] = rest;
  if (second === undefined) return [first];
  if (third === undefined) return [first, second];
  if (fourth === undefined) return [first, second, third];
  return [first, second, third, fourth];
}

type DialogState = { readonly kind: 'threshold' | 'adjust'; readonly level: StockLevel } | null;

function LevelsList() {
  const t = useTranslations('stock.levels');
  useRealtime(STOCK_REALTIME_MAP);
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const search = useSearchParams();
  const access = useStockAccess();
  const me = useMe().data;
  const { branchId, setBranchId } = useBranch();
  const switchLabel = useId();
  const categories = useProductCategories().data ?? [];
  const [text, setText] = useState(search.get('q') ?? '');
  const [q, setQ] = useState(text);
  const [states, setStates] = useState<readonly StockState[]>(() =>
    STATES.filter((state) => search.getAll('state').includes(state)),
  );
  const [sellable, setSellable] = useState<boolean | undefined>(() => {
    const value = search.get('sellable');
    return value === 'true' ? true : value === 'false' ? false : undefined;
  });
  const [categoryId, setCategoryId] = useState(search.get('category_id') ?? '');
  const [hideZero, setHideZero] = useState(search.get('include_zero') === 'false');
  const [productId, setProductId] = useState(search.get('product') ?? '');
  const [dialog, setDialog] = useState<DialogState>(null);

  // The notification link names the branch by its id (`?branch=<id>`): the chip follows it once. The chip
  // itself mirrors its choice as `?branch=<code>` or `all` (BranchSwitcher) and reads it back by itself, so
  // a value that is no branch id in scope is not a link for this effect — feeding a code to the chip sent
  // `branch_id=B2` to the API, which refused it and left the old rows on screen.
  const linkedBranch = search.get('branch');
  const linkedBranchId = me?.branches_in_scope.find((branch) => branch.id === linkedBranch)?.id;
  const followed = useRef(false);
  useEffect(() => {
    if (followed.current || linkedBranchId === undefined) return;
    followed.current = true;
    setBranchId(linkedBranchId);
  }, [linkedBranchId, setBranchId]);

  // The request follows the box 300 ms after the last key.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  // The filters in the address (AD-LIST-05), next to the `branch` and `product` of a notification link.
  useEffect(() => {
    const params = new URLSearchParams();
    if (linkedBranch !== null) params.set('branch', linkedBranch);
    if (productId !== '') params.set('product', productId);
    if (q.trim() !== '') params.set('q', q.trim());
    for (const state of states) params.append('state', state);
    if (sellable !== undefined) params.set('sellable', String(sellable));
    if (categoryId !== '') params.set('category_id', categoryId);
    if (hideZero) params.set('include_zero', 'false');
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [linkedBranch, productId, q, states, sellable, categoryId, hideZero]);

  const list = useStockLevels({
    branchId: branchId === ALL_BRANCHES ? undefined : branchId,
    q,
    states,
    sellable,
    categoryId: categoryId === '' ? undefined : categoryId,
    includeZero: !hideZero,
    wide: productId !== '',
  });
  const rows = productId === '' ? list.items : list.items.filter((l) => l.product.id === productId);
  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((b) => b.id === id);
    return branch === undefined ? NOTHING : localized(branch, 'name', locale);
  };

  const toggleState = (state: StockState) =>
    setStates((current) =>
      current.includes(state) ? current.filter((s) => s !== state) : [...current, state],
    );

  const quantityCell = (level: StockLevel) => (
    <span className="flex items-center justify-end gap-2">
      {level.state === StockState.NEGATIVE ? <FlagChip flag="negative_stock" /> : null}
      {level.state === StockState.LOW ? <FlagChip flag="low_stock" /> : null}
      <span
        className="tabular-nums font-semibold"
        data-testid={`level-quantity-${level.product.id}`}
      >
        {quantityText(level.quantity_on_hand)}
      </span>
    </span>
  );
  const thresholdCell = (level: StockLevel) =>
    level.effective_threshold === null ? (
      NOTHING
    ) : (
      <span className="tabular-nums">
        {level.effective_threshold}
        {level.low_stock_threshold === null ? null : (
          <span className="ms-1 text-xs text-muted-foreground">{t('branchThreshold')}</span>
        )}
      </span>
    );
  const actions = (level: StockLevel) => {
    const update = access.canUpdate(level.branch_id);
    const adjust = access.canAdjust(level.branch_id);
    if (!update && !adjust) return null;
    return (
      <span className="flex flex-wrap justify-end gap-2">
        {update ? (
          <Button
            onClick={() => setDialog({ kind: 'threshold', level })}
            data-testid={`set-threshold-${level.product.id}`}
          >
            {t('setThreshold')}
          </Button>
        ) : null}
        {adjust ? (
          <Button
            onClick={() => setDialog({ kind: 'adjust', level })}
            data-testid={`adjust-${level.product.id}`}
          >
            {t('adjust')}
          </Button>
        ) : null}
      </span>
    );
  };
  const productCell = (level: StockLevel) => (
    <span className="grid gap-0.5" data-testid={`level-row-${level.product.id}`}>
      <span className="font-semibold">
        <DataText>{localized(level.product, 'name', locale)}</DataText>
      </span>
      {level.product.sku === null ? null : (
        <span className="text-sm text-muted-foreground">
          <DataText>{level.product.sku}</DataText>
        </span>
      )}
    </span>
  );

  const allBranches = branchId === ALL_BRANCHES;
  const columns: readonly DataTableColumn<StockLevel>[] = [
    { key: 'product', header: t('column.product'), kind: 'custom', render: productCell },
    ...(allBranches
      ? [
          {
            key: 'branch',
            header: t('column.branch'),
            kind: 'text' as const,
            value: (level: StockLevel) => branchName(level.branch_id),
          },
        ]
      : []),
    { key: 'quantity', header: t('column.quantity'), kind: 'custom', render: quantityCell },
    { key: 'threshold', header: t('column.threshold'), kind: 'custom', render: thresholdCell },
    {
      key: 'incoming',
      header: t('column.incoming'),
      kind: 'qty',
      value: (l) => l.incoming_quantity,
    },
    { key: 'actions', kind: 'custom', render: actions },
  ];

  const filtered = q.trim() !== '' || states.length > 0 || sellable !== undefined || hideZero;
  let content;
  if (rows.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={list.retry}
        />
      </MainQueryState>
    );
  } else if (!list.loading && rows.length === 0) {
    content = <EmptyState title={filtered || productId !== '' ? t('emptySearch') : t('empty')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(level) => `${level.branch_id}:${level.product.id}`}
          card={(level) => ({
            fields: cardFields(productCell(level), [
              quantityCell(level),
              <span key="threshold">{thresholdCell(level)}</span>,
              ...(actions(level) === null ? [] : [<span key="actions">{actions(level)}</span>]),
            ]),
          })}
          userId={me?.user.id ?? ''}
          storageKey="stock-levels"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="stock-levels">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        filterBar={
          <div className="flex flex-col gap-3">
            <SearchInput
              value={text}
              onChange={setText}
              onSearch={setQ}
              placeholder={t('searchPlaceholder')}
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('column.quantity')}>
              {STATES.map((state) => (
                <ChipToggle
                  key={state}
                  pressed={states.includes(state)}
                  onPress={() => toggleState(state)}
                  testId={`levels-state-${state}`}
                >
                  {t(`filter.${state}`)}
                </ChipToggle>
              ))}
              <ChipToggle
                pressed={sellable === true}
                onPress={() => setSellable(sellable === true ? undefined : true)}
              >
                {t('filter.sold')}
              </ChipToggle>
              <ChipToggle
                pressed={sellable === false}
                onPress={() => setSellable(sellable === false ? undefined : false)}
              >
                {t('filter.shopUse')}
              </ChipToggle>
              {productId === '' ? null : (
                <ChipToggle pressed onPress={() => setProductId('')} testId="levels-one-product">
                  {t('filter.oneProduct')}
                </ChipToggle>
              )}
            </div>
            {categories.length > 1 ? (
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label={t('filter.allCategories')}
              >
                <ChipToggle pressed={categoryId === ''} onPress={() => setCategoryId('')}>
                  {t('filter.allCategories')}
                </ChipToggle>
                {categories.map((category) => (
                  <ChipToggle
                    key={category.id}
                    pressed={categoryId === category.id}
                    onPress={() => setCategoryId(category.id)}
                  >
                    <DataText>{localized(category, 'name', locale)}</DataText>
                  </ChipToggle>
                ))}
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <Switch
                checked={hideZero}
                onChange={setHideZero}
                aria-labelledby={switchLabel}
                data-testid="levels-hide-zero"
              />
              <span id={switchLabel} className="text-sm">
                {t('filter.hideZero')}
              </span>
            </div>
          </div>
        }
      />
      {content}
      {dialog?.kind === 'threshold' ? (
        <ThresholdDialog level={dialog.level} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === 'adjust' ? (
        <AdjustmentDialog
          branchId={dialog.level.branch_id}
          product={dialog.level.product}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

/** The page: without a stock code the forbidden page, and no request is made. */
export function StockLevelsScreen() {
  const access = useStockAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <LevelsList />;
}
