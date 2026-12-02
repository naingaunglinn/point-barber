'use client';

import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import { type Supplier, SupplierStatus } from '@point/shared';
import {
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  PageHeader,
  Pagination,
  StatusBadge,
  Switch,
  filterFromSearch,
} from '@point/ui';

import { SupplierDrawer } from '../../../../../components/suppliers/SupplierDrawer';
import { screenProblem } from '../../../../../lib/pos/problem';
import type { SupplierFilters } from '../../../../../lib/products/products.keys';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { useSupplierAccess } from '../../../../../lib/suppliers/access';
import { useSupplierList } from '../../../../../lib/suppliers/queries';

// /stock/suppliers — Stock › Suppliers (add-product-catalogue spec "The suppliers screen" · AD-NAV-02 · AD-NAV-06
// · AD-LIST-01 / 02 / 05 · AD-PERM-02 · design D11): the suppliers by name — name, phone, the muted badge of an
// INACTIVE or archived one (none for ACTIVE) — a table from 768 px, one card per supplier below; 25 rows a page
// by cursor. Filters: the search "Name or phone" and the status chips (in the address; none = Active and
// Inactive) and "Show archived". A row, and *Add supplier*, open the supplier drawer (`?drawer=supplier:<id>`),
// which the address opens too. Without a `supplier.*` code the forbidden page; the write controls need
// company-scope codes.

const STATUS_CODES = [SupplierStatus.ACTIVE, SupplierStatus.INACTIVE];
const DRAWER = /^supplier:(.+)$/;

function SuppliersList() {
  const t = useTranslations('suppliers');
  const search = useSearchParams();
  const access = useSupplierAccess();
  const me = useMe().data;
  const switchLabel = useId();
  const [filter, setFilter] = useState<FilterValue>(() =>
    filterFromSearch(new URLSearchParams(search.toString())),
  );
  const [archived, setArchived] = useState(search.get('include_archived') === 'true');
  // The drawer's target: `new` or a supplier id, from the address on the first render.
  const [target, setTarget] = useState<string | null>(() => {
    const requested = DRAWER.exec(search.get('drawer') ?? '')?.[1] ?? null;
    return requested === 'new' && !access.create ? null : requested;
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete('include_archived');
    if (archived) params.set('include_archived', 'true');
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [archived]);

  const filters: SupplierFilters = {
    q: filter.q ?? '',
    statuses:
      filter.status !== undefined && filter.status.length > 0 ? filter.status : STATUS_CODES,
    includeArchived: archived,
  };
  const list = useSupplierList(filters);

  const nameCell = (supplier: Supplier) => (
    <button
      type="button"
      className="text-start font-semibold text-primary underline-offset-2 hover:underline"
      onClick={() => setTarget(supplier.id)}
      data-testid={`supplier-row-${supplier.id}`}
    >
      <DataText>{supplier.name}</DataText>
    </button>
  );
  const badge = (supplier: Supplier) => {
    if (supplier.archived_at !== null) return <StatusBadge table="suppliers" state="ARCHIVED" />;
    return supplier.status === SupplierStatus.INACTIVE ? (
      <StatusBadge table="suppliers" code={supplier.status} />
    ) : null;
  };
  const columns: readonly DataTableColumn<Supplier>[] = [
    { key: 'name', header: t('list.column.name'), kind: 'custom', render: nameCell },
    {
      key: 'phone',
      header: t('list.column.phone'),
      kind: 'text',
      value: (supplier) => supplier.phone ?? '–',
    },
    { key: 'status', header: t('list.column.status'), kind: 'custom', render: badge },
  ];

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
    const filtered = filters.q.trim() !== '' || archived || (filter.status ?? []).length > 0;
    content = <EmptyState title={filtered ? t('list.emptyFiltered') : t('list.empty')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(supplier) => supplier.id}
          card={(supplier) => ({
            fields: [
              nameCell(supplier),
              <DataText key="phone">{supplier.phone ?? '–'}</DataText>,
              <span key="status">{badge(supplier)}</span>,
            ],
          })}
          userId={me?.user.id ?? ''}
          storageKey="stock-suppliers"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="suppliers-list">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        primary={{
          label: t('new'),
          allowed: access.create,
          onPress: () => setTarget('new'),
          testId: 'supplier-new',
        }}
        filterBar={
          <div className="flex flex-col gap-3">
            <FilterBar
              value={filter}
              onChange={setFilter}
              search={{ placeholder: t('search') }}
              presets={[]}
              statuses={{ table: 'suppliers', codes: STATUS_CODES }}
            />
            <div className="flex items-center gap-2">
              <Switch
                checked={archived}
                onChange={setArchived}
                aria-labelledby={switchLabel}
                data-testid="suppliers-archived"
              />
              <span id={switchLabel} className="text-sm">
                {t('list.showArchived')}
              </span>
            </div>
          </div>
        }
      />
      {content}
      {target === null ? null : <SupplierDrawer target={target} onClose={() => setTarget(null)} />}
    </div>
  );
}

/** The page: without a supplier code the forbidden page, and no request is made. */
export function SuppliersScreen() {
  const access = useSupplierAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <SuppliersList />;
}
