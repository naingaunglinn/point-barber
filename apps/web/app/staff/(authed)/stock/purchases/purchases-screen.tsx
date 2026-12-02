'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { type PurchaseListItem, PurchaseStatus, moneyFromWire } from '@point/shared';
import {
  ALL_BRANCHES,
  type CardFields,
  ChoiceGroup,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  FlagChip,
  MoneyText,
  PageHeader,
  Pagination,
  StatusBadge,
  filterFromSearch,
  useGuardedRouter,
} from '@point/ui';

import { ChipToggle } from '../../../../../components/stock/ChipToggle';
import { usePurchaseAccess } from '../../../../../lib/purchases/access';
import { usePurchaseFormatters } from '../../../../../lib/purchases/format';
import { usePurchases, useSupplierPicker } from '../../../../../lib/purchases/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useBranch } from '../../../../../lib/session/branch';
import { useGrantsMe } from '../../../../../lib/session/grants';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /stock/purchases — Purchases (add-purchases spec "The purchases list screen" · AD-STK-03 · AD-LIST-01 / 05 ·
// AD-CMP-05 · AD-PERM-02 · PU10 ★ · design D11 · task 7.2): per purchase the date, supplier, invoice, branches,
// number of lines, total ("—" when other branches' lines are hidden), the status badge and the chip *Waiting to
// post* while the post request stands. Filters, kept in the address: status chips (Draft and Posted on open),
// the date range, the search "Invoice or supplier", the supplier and *Waiting to post*; the branch is the
// branch chip's. 25 rows at a time; a table from 768 px, cards below. *New purchase* only with
// `purchase.create`. Without a purchase code the forbidden page.

const SEARCH_DELAY_MS = 300;
const NOTHING = '—';
const STATUS_CODES = [PurchaseStatus.DRAFT, PurchaseStatus.POSTED, PurchaseStatus.CANCELLED];
const DEFAULT_STATUSES = [PurchaseStatus.DRAFT, PurchaseStatus.POSTED];
const ALL_SUPPLIERS = '';

/** A card: the first field is its title; the rest are the fields that exist (AD-LIST-02 — 1 to 4). */
function cardFields(first: ReactNode, rest: readonly ReactNode[]): CardFields {
  const [second, third, fourth] = rest;
  if (second === undefined) return [first];
  if (third === undefined) return [first, second];
  if (fourth === undefined) return [first, second, third];
  return [first, second, third, fourth];
}

function PurchaseList() {
  const t = useTranslations('purchases');
  const router = useGuardedRouter();
  const search = useSearchParams();
  const access = usePurchaseAccess();
  const me = useMe().data;
  const grants = useGrantsMe();
  const words = usePurchaseFormatters(grants.branches_in_scope);
  const { branchId } = useBranch();
  const suppliers = useSupplierPicker().data ?? [];
  const [filter, setFilter] = useState<FilterValue>(() => {
    const { q, from, to, status } = filterFromSearch(new URLSearchParams(search.toString()));
    return {
      ...(q === undefined ? {} : { q }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      status: status ?? DEFAULT_STATUSES,
    };
  });
  const [supplierId, setSupplierId] = useState(search.get('supplier_id') ?? ALL_SUPPLIERS);
  const [waiting, setWaiting] = useState(search.get('post_requested') === 'true');
  const [q, setQ] = useState(filter.q ?? '');

  // The request follows the box 300 ms after the last key.
  useEffect(() => {
    const timer = setTimeout(() => setQ(filter.q ?? ''), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [filter.q]);

  // The supplier and *Waiting to post* in the address, next to the filter bar's own members (AD-LIST-05).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (supplierId === ALL_SUPPLIERS) params.delete('supplier_id');
    else params.set('supplier_id', supplierId);
    if (waiting) params.set('post_requested', 'true');
    else params.delete('post_requested');
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [supplierId, waiting]);

  const list = usePurchases({
    statuses: filter.status ?? DEFAULT_STATUSES,
    branchId: branchId === ALL_BRANCHES ? undefined : branchId,
    supplierId: supplierId === ALL_SUPPLIERS ? undefined : supplierId,
    from: filter.from,
    to: filter.to,
    q,
    waiting,
  });

  const open = (purchase: PurchaseListItem) => router.push(`/stock/purchases/${purchase.id}`);
  const dateCell = (purchase: PurchaseListItem) => (
    <span className="font-semibold" data-testid={`purchase-row-${purchase.id}`}>
      {words.date(purchase.business_date)}
    </span>
  );
  const supplierCell = (purchase: PurchaseListItem) =>
    purchase.supplier === null || purchase.supplier === undefined ? (
      NOTHING
    ) : (
      <DataText>{purchase.supplier.name}</DataText>
    );
  const invoiceCell = (purchase: PurchaseListItem) =>
    purchase.invoice_reference === null || purchase.invoice_reference === undefined ? (
      NOTHING
    ) : (
      <DataText>{purchase.invoice_reference}</DataText>
    );
  // The branches in the user's scope by name; a branch outside it is counted, never named.
  const branchesCell = (purchase: PurchaseListItem) => {
    const names = purchase.branch_ids.flatMap((id) => words.branchName(id) ?? []);
    const hidden = purchase.branch_ids.length - names.length;
    const more = ` +${hidden}`;
    return (
      <span>
        <DataText>{names.join(', ')}</DataText>
        {hidden > 0 ? <span className="tabular-nums">{more}</span> : null}
      </span>
    );
  };
  const totalCell = (purchase: PurchaseListItem) =>
    purchase.total_amount === null || purchase.total_amount === undefined ? (
      <span title={t('list.partial')} aria-label={t('list.partial')}>
        {NOTHING}
      </span>
    ) : (
      <MoneyText amount={moneyFromWire(purchase.total_amount)} />
    );
  const statusCell = (purchase: PurchaseListItem) => (
    <span className="flex flex-wrap items-center gap-2">
      <StatusBadge table="purchases" code={purchase.status} />
      {purchase.status === PurchaseStatus.DRAFT && purchase.post_requested_at != null ? (
        <FlagChip flag="waiting_to_post" />
      ) : null}
    </span>
  );

  const columns: readonly DataTableColumn<PurchaseListItem>[] = [
    { key: 'date', header: t('col.date'), kind: 'custom', render: dateCell },
    { key: 'supplier', header: t('col.supplier'), kind: 'custom', render: supplierCell },
    { key: 'invoice', header: t('col.invoice'), kind: 'custom', render: invoiceCell },
    { key: 'branches', header: t('col.branches'), kind: 'custom', render: branchesCell },
    { key: 'lines', header: t('col.lines'), kind: 'qty', value: (purchase) => purchase.line_count },
    { key: 'total', header: t('col.total'), kind: 'custom', render: totalCell },
    { key: 'status', header: t('col.status'), kind: 'custom', render: statusCell },
  ];

  const filtered =
    q.trim() !== '' ||
    filter.from !== undefined ||
    supplierId !== ALL_SUPPLIERS ||
    waiting ||
    (filter.status ?? []).length !== DEFAULT_STATUSES.length ||
    !DEFAULT_STATUSES.every((code) => (filter.status ?? []).includes(code));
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
    content = filtered ? (
      <EmptyState title={t('list.emptySearch')} />
    ) : (
      <EmptyState
        title={t('list.empty')}
        action={{
          label: t('list.new'),
          allowed: access.canCreate,
          onPress: () => router.push('/stock/purchases/new'),
        }}
      />
    );
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(purchase) => purchase.id}
          card={(purchase) => ({
            fields: cardFields(
              <span key="title" className="flex flex-wrap items-center gap-x-2">
                {dateCell(purchase)}
                <span className="font-normal">{supplierCell(purchase)}</span>
              </span>,
              [
                <span key="invoice">
                  {invoiceCell(purchase)} · {branchesCell(purchase)} · {purchase.line_count}
                </span>,
                <span key="total">{totalCell(purchase)}</span>,
                <span key="status">{statusCell(purchase)}</span>,
              ],
            ),
          })}
          userId={me?.user.id ?? ''}
          storageKey="purchases"
          loading={list.loading}
          onRowPress={open}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="purchases-list">
      <title>{t('list.title')}</title>
      <PageHeader
        title={t('list.title')}
        primary={{
          label: t('list.new'),
          allowed: access.canCreate,
          onPress: () => router.push('/stock/purchases/new'),
          testId: 'purchase-new',
        }}
        filterBar={
          <div className="flex flex-col gap-3">
            <div data-testid="purchases-filter">
              <FilterBar
                value={filter}
                onChange={setFilter}
                search={{ placeholder: t('list.search') }}
                statuses={{ table: 'purchases', codes: STATUS_CODES }}
              />
            </div>
            <div className="flex flex-wrap items-end gap-3">
              <ChoiceGroup
                label={t('col.supplier')}
                value={supplierId}
                onChange={setSupplierId}
                options={[
                  { value: ALL_SUPPLIERS, label: t('list.allSuppliers') },
                  ...suppliers.map((supplier) => ({ value: supplier.id, label: supplier.name })),
                ]}
                data-testid="purchases-supplier"
              />
              <ChipToggle
                pressed={waiting}
                onPress={() => setWaiting(!waiting)}
                testId="purchases-waiting"
              >
                {t('list.waiting')}
              </ChipToggle>
            </div>
          </div>
        }
      />
      {content}
    </div>
  );
}

/** The page: without a purchase code the forbidden page, and no request is made. */
export function PurchasesScreen() {
  const access = usePurchaseAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <PurchaseList />;
}
