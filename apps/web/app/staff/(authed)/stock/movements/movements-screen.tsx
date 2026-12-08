'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import {
  type CardFields,
  type Action,
  ALL_BRANCHES,
  Button,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  DataText,
  DateInput,
  DateText,
  Dialog,
  EmptyState,
  ErrorState,
  FormAlert,
  PageHeader,
  Pagination,
} from '@point/ui';
import {
  type ProductPick,
  type RecomputeResult,
  type StockMovement,
  MovementType,
  localized,
} from '@point/shared';

import { AdjustmentDialog } from '../../../../../components/stock/AdjustmentDialog';
import { ChipToggle } from '../../../../../components/stock/ChipToggle';
import { MovementDrawer } from '../../../../../components/stock/MovementDrawer';
import { MovementReference } from '../../../../../components/stock/MovementReference';
import { ProductPicker } from '../../../../../components/stock/ProductPicker';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { STOCK_REALTIME_MAP } from '../../../../../lib/stock/stock-map';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { useStockAccess } from '../../../../../lib/stock/access';
import { signedQuantityText } from '../../../../../lib/stock/format';
import { useRecomputeLevels, useStockMovements } from '../../../../../lib/stock/queries';

// /stock/movements and /stock/movements/<id> — Movements (add-stock-levels-usage spec "The Movements screen lists
// the ledger and recomputes for `stock.update` holders" · AD-STK-02 · AD-LIST-05 · AD-CONF-01 · AD-NAV-06 ·
// design D14): the branch of the branch chip (All branches lists every branch in scope); filters by product (the
// picker), type, date range and recorder, kept in the address; from 768 px a table — date and time, type, signed
// quantity, balance after, recorded by, reference link, reason, note — below it one card per row, 25 at a time;
// a row opens its movement in a drawer (`?drawer=movement:<id>`; `/stock/movements/<id>` is the notification
// target). *Recompute* (`stock.update`) asks first and then shows "Checked n · fixed m"; *New adjustment*
// (`stock.adjust`) opens the adjustment dialog for the chosen branch. Without a stock code, the forbidden page.

const NOTHING = '–';
const DATE_ADDRESS = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = Object.values(MovementType);
const OWN_PARAMS = ['product', 'type', 'from', 'to', 'by'] as const;

const dateOf = (value: string | null): string | undefined =>
  value !== null && DATE_ADDRESS.test(value) ? value : undefined;

/** A card: the date first, then up to three facts (AD-LIST-02 — 1 to 4). */
function cardFields(first: ReactNode, rest: readonly ReactNode[]): CardFields {
  const [second, third, fourth] = rest;
  if (second === undefined) return [first];
  if (third === undefined) return [first, second];
  if (fourth === undefined) return [first, second, third];
  return [first, second, third, fourth];
}

function MovementsList({ openId }: { readonly openId: string | undefined }) {
  const t = useTranslations('stock.movements');
  useRealtime(STOCK_REALTIME_MAP);
  const tType = useTranslations('status.movementType');
  const tRecompute = useTranslations('stock.recompute');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const search = useSearchParams();
  const access = useStockAccess();
  const me = useMe().data;
  const { branchId, startBranch } = useBranch();
  const recompute = useRecomputeLevels();
  const [productId, setProductId] = useState(search.get('product') ?? '');
  const [productName, setProductName] = useState<ProductPick | null>(null);
  const [types, setTypes] = useState<readonly MovementType[]>(() =>
    TYPES.filter((type) => search.getAll('type').includes(String(type))),
  );
  const [from, setFrom] = useState<string | undefined>(dateOf(search.get('from')));
  const [to, setTo] = useState<string | undefined>(dateOf(search.get('to')));
  const [recorder, setRecorder] = useState(search.get('by') ?? '');
  // The recorders seen on the pages so far: the ledger has no list of people for this filter.
  const [recorders, setRecorders] = useState<ReadonlyMap<string, string>>(new Map());
  const [drawerId, setDrawerId] = useState<string | null>(openId ?? null);
  const [picking, setPicking] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<RecomputeResult | null>(null);
  const [recomputeProblem, setRecomputeProblem] = useState<ReturnType<typeof screenProblem> | null>(
    null,
  );

  const allBranches = branchId === ALL_BRANCHES;
  const singleBranch = allBranches ? undefined : branchId;
  // The product picker needs one branch for the quantities it shows: the chosen one, else the start branch.
  const pickerBranch = singleBranch ?? startBranch?.id;

  // The filters in the address (AD-LIST-05); the drawer's own `?drawer=` stays.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const name of OWN_PARAMS) params.delete(name);
    if (productId !== '') params.set('product', productId);
    for (const type of types) params.append('type', String(type));
    if (from !== undefined) params.set('from', from);
    if (to !== undefined) params.set('to', to);
    if (recorder !== '') params.set('by', recorder);
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [productId, types, from, to, recorder]);

  const list = useStockMovements({
    branchId: singleBranch,
    productId: productId === '' ? undefined : productId,
    types,
    from,
    to: from !== undefined && to !== undefined && to < from ? undefined : to,
    recordedByUserId: recorder === '' ? undefined : recorder,
  });
  const rows = list.items;

  useEffect(() => {
    if (rows.length === 0) return;
    setRecorders((known) => {
      const next = new Map(known);
      for (const row of rows) next.set(row.recorded_by.user_id, row.recorded_by.display_name);
      return next.size === known.size ? known : next;
    });
  }, [rows]);

  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((b) => b.id === id);
    return branch === undefined ? NOTHING : localized(branch, 'name', locale);
  };
  const chosenProduct =
    productName?.id === productId
      ? productName
      : rows.find((row) => row.product.id === productId)?.product;

  const toggleType = (type: MovementType) =>
    setTypes((current) =>
      current.includes(type) ? current.filter((value) => value !== type) : [...current, type],
    );

  const canRecompute =
    singleBranch === undefined ? access.anyUpdate : access.canUpdate(singleBranch);
  const canAdjust = singleBranch !== undefined && access.canAdjust(singleBranch);

  const runRecompute = async () => {
    setRecomputeProblem(null);
    try {
      setResult(
        await recompute.mutateAsync(singleBranch === undefined ? {} : { branch_id: singleBranch }),
      );
    } catch (error) {
      setResult(null);
      setRecomputeProblem(screenProblem(error));
    }
    setConfirming(false);
  };

  const quantityCell = (movement: StockMovement) => (
    <span className="flex justify-end">
      <span className="tabular-nums font-semibold" data-testid={`movement-quantity-${movement.id}`}>
        {signedQuantityText(movement.quantity_delta)}
      </span>
    </span>
  );
  const productCell = (movement: StockMovement) => (
    <DataText>{localized(movement.product, 'name', locale)}</DataText>
  );
  const dateCell = (movement: StockMovement) => (
    <span data-testid={`movement-row-${movement.id}`}>
      <DateText value={movement.occurred_at} mode="datetime" />
    </span>
  );
  const reasonOf = (movement: StockMovement) =>
    movement.adjustment_reason === null
      ? NOTHING
      : localized(movement.adjustment_reason, 'name', locale);

  const columns: readonly DataTableColumn<StockMovement>[] = [
    { key: 'date', header: t('column.date'), kind: 'custom', render: dateCell },
    { key: 'product', header: t('filter.product'), kind: 'custom', render: productCell },
    ...(allBranches
      ? [
          {
            key: 'branch',
            header: t('drawer.branch'),
            kind: 'text' as const,
            value: (movement: StockMovement) => branchName(movement.branch_id),
          },
        ]
      : []),
    {
      key: 'type',
      header: t('column.type'),
      kind: 'text',
      value: (movement) => tType(`${movement.movement_type}`),
    },
    { key: 'quantity', header: t('column.quantity'), kind: 'custom', render: quantityCell },
    {
      key: 'balance',
      header: t('column.balance'),
      kind: 'qty',
      value: (movement) => movement.balance_after,
    },
    {
      key: 'by',
      header: t('column.by'),
      kind: 'text',
      value: (movement) => movement.recorded_by.display_name,
    },
    {
      key: 'reference',
      header: t('column.reference'),
      kind: 'custom',
      render: (movement) => <MovementReference reference={movement.reference} />,
    },
    { key: 'reason', header: t('column.reason'), kind: 'text', value: reasonOf },
    {
      key: 'note',
      header: t('column.note'),
      kind: 'text',
      value: (movement) => movement.note ?? NOTHING,
    },
  ];

  const filtered =
    productId !== '' ||
    types.length > 0 ||
    from !== undefined ||
    to !== undefined ||
    recorder !== '';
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
    content = <EmptyState title={filtered ? t('emptySearch') : t('empty')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(movement) => movement.id}
          card={(movement) => ({
            fields: cardFields(dateCell(movement), [
              <span key="what" className="flex items-center justify-between gap-3">
                <span className="grid min-w-0 gap-0.5">
                  {productCell(movement)}
                  <span className="text-sm text-muted-foreground">
                    {tType(`${movement.movement_type}`)}
                  </span>
                </span>
                {quantityCell(movement)}
              </span>,
              <span key="balance" className="flex gap-2 text-sm text-muted-foreground">
                <span>{t('column.balance')}</span>
                <span className="tabular-nums">{movement.balance_after}</span>
              </span>,
              <span key="by" className="text-sm">
                <DataText>{movement.recorded_by.display_name}</DataText>
              </span>,
            ]),
          })}
          onRowPress={(movement) => setDrawerId(movement.id)}
          userId={me?.user.id ?? ''}
          storageKey="stock-movements"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  const actions: readonly Action[] = [
    {
      label: t('newAdjustment'),
      onPress: () => setAdjusting(true),
      allowed: canAdjust,
      testId: 'movements-new-adjustment',
    },
    {
      label: tRecompute('action'),
      onPress: () => setConfirming(true),
      allowed: canRecompute,
      testId: 'movements-recompute',
    },
  ];

  return (
    <div className="grid w-full gap-6" data-testid="stock-movements">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        secondary={actions}
        filterBar={
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end gap-3">
              {pickerBranch === undefined ? null : (
                <div className="flex items-center gap-2">
                  <Button onClick={() => setPicking(true)} data-testid="movements-product">
                    {chosenProduct === undefined
                      ? t('filter.chooseProduct')
                      : localized(chosenProduct, 'name', locale)}
                  </Button>
                  {productId === '' ? null : (
                    <Button
                      onClick={() => {
                        setProductId('');
                        setProductName(null);
                      }}
                      data-testid="movements-clear-product"
                    >
                      {t('filter.clearProduct')}
                    </Button>
                  )}
                </div>
              )}
              <DateInput
                value={from ?? null}
                onChange={(value) => setFrom(value ?? undefined)}
                {...(to === undefined ? {} : { max: to })}
                aria-label={t('filter.from')}
              />
              <DateInput
                value={to ?? null}
                onChange={(value) => setTo(value ?? undefined)}
                {...(from === undefined ? {} : { min: from })}
                aria-label={t('filter.to')}
              />
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('filter.type')}>
              {TYPES.map((type) => (
                <ChipToggle
                  key={type}
                  pressed={types.includes(type)}
                  onPress={() => toggleType(type)}
                  testId={`movements-type-${type}`}
                >
                  {tType(`${type}`)}
                </ChipToggle>
              ))}
            </div>
            {recorders.size > 1 || recorder !== '' ? (
              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label={t('filter.recordedBy')}
              >
                <ChipToggle pressed={recorder === ''} onPress={() => setRecorder('')}>
                  {t('filter.everyone')}
                </ChipToggle>
                {[...recorders].map(([userId, name]) => (
                  <ChipToggle
                    key={userId}
                    pressed={recorder === userId}
                    onPress={() => setRecorder(userId)}
                    testId={`movements-recorder-${userId}`}
                  >
                    <DataText>{name}</DataText>
                  </ChipToggle>
                ))}
              </div>
            ) : null}
          </div>
        }
      />
      {result === null ? null : (
        <p role="status" className="font-semibold" data-testid="recompute-result">
          {tRecompute('result', { checked: result.checked, fixed: result.fixed })}
        </p>
      )}
      {content}
      {picking && pickerBranch !== undefined ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPicking(false);
          }}
          title={t('filter.chooseProduct')}
        >
          <ProductPicker
            branchId={pickerBranch}
            purpose="adjust"
            selectedId={productId}
            onPick={(product) => {
              setProductId(product.id);
              setProductName(product);
              setPicking(false);
            }}
          />
        </Dialog>
      ) : null}
      {adjusting && singleBranch !== undefined ? (
        <AdjustmentDialog branchId={singleBranch} onClose={() => setAdjusting(false)} />
      ) : null}
      <ConfirmDialog
        open={confirming}
        title={tRecompute('action')}
        consequence={tRecompute('confirm')}
        confirmLabel={tRecompute('action')}
        onConfirm={runRecompute}
        onCancel={() => {
          setConfirming(false);
          setRecomputeProblem(null);
        }}
      />
      {recomputeProblem === null ? null : (
        <FormAlert problem={recomputeProblem} data-testid="recompute-alert" />
      )}
      {drawerId === null ? null : (
        <MovementDrawer
          id={drawerId}
          known={rows.find((row) => row.id === drawerId)}
          branchName={branchName}
          onClose={() => setDrawerId(null)}
        />
      )}
    </div>
  );
}

/** The page: without a stock code the forbidden page, and no request is made. */
export function MovementsScreen({ openId }: { readonly openId?: string }) {
  const access = useStockAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <MovementsList openId={openId} />;
}
