'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type ProductListItem,
  ProductStatus,
  StockState,
  localized,
  moneyFromWire,
} from '@point/shared';
import {
  ALL_BRANCHES,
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
  Switch,
  filterFromSearch,
} from '@point/ui';

import { CategoryPanel } from '../../../../../components/products/CategoryPanel';
import { ChipToggle } from '../../../../../components/stock/ChipToggle';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useProductAccess } from '../../../../../lib/products/access';
import type { ProductFilters } from '../../../../../lib/products/products.keys';
import { useManagedCategories, useProductList } from '../../../../../lib/products/queries';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';
import { quantityText } from '../../../../../lib/stock/format';

// /stock/products — Stock › Products (add-product-catalogue spec "The products screen and its category panel" ·
// AD-STK-01 · AD-LIST-01 / 02 / 05 · AD-CMP-05 / 06 · AD-PERM-02 · design D11): the management list from
// P6.PRD.01 — name in the UI language (Myanmar when the English one is empty), category, SKU, price
// (`12,000 Ks`) or "Shop use", the low-stock threshold and the badge (none for ACTIVE, muted for INACTIVE and
// archived) — a table from 768 px, one card per product below; 25 rows a page by cursor. Filters: the search
// "Name or SKU" and the status chips (in the address; none = Active and Inactive), the category, "Sold to
// customers" / "Shop use" and "Show archived" (also in the address). With a branch chosen in the branch
// switcher the list adds that branch's quantity with the flags Negative stock / Low stock. The category panel
// is on the same screen. *Add product* and the panel's writes need company-scope codes; without any `product.*`
// code the forbidden page.

const NOTHING = '–';
const STATUS_CODES = [ProductStatus.ACTIVE, ProductStatus.INACTIVE];

function readSellable(value: string | null): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}

function ProductsList() {
  const t = useTranslations('products');
  const locale = useLocale() as Locale;
  const router = useRouter();
  const search = useSearchParams();
  const access = useProductAccess();
  const me = useMe().data;
  const { branchId } = useBranch();
  const switchLabel = useId();
  const [filter, setFilter] = useState<FilterValue>(() =>
    filterFromSearch(new URLSearchParams(search.toString())),
  );
  const [categoryId, setCategoryId] = useState(search.get('category_id') ?? '');
  const [sellable, setSellable] = useState<boolean | undefined>(() =>
    readSellable(search.get('sellable')),
  );
  const [archived, setArchived] = useState(search.get('include_archived') === 'true');
  const categories = useManagedCategories(false).data ?? [];

  // The filters' own members in the address (AD-LIST-05), next to the `q` and `status` the FilterBar keeps.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    params.delete('category_id');
    params.delete('sellable');
    params.delete('include_archived');
    if (categoryId !== '') params.set('category_id', categoryId);
    if (sellable !== undefined) params.set('sellable', String(sellable));
    if (archived) params.set('include_archived', 'true');
    const next = params.toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [categoryId, sellable, archived]);

  const filters: ProductFilters = {
    q: filter.q ?? '',
    statuses:
      filter.status !== undefined && filter.status.length > 0 ? filter.status : STATUS_CODES,
    categoryId: categoryId === '' ? undefined : categoryId,
    sellable,
    includeArchived: archived,
    branchId: branchId === ALL_BRANCHES ? undefined : branchId,
  };
  const list = useProductList(filters);
  const withStock = filters.branchId !== undefined;

  const categoryName = (id: string) => {
    const category = categories.find((item) => item.id === id);
    return category === undefined ? NOTHING : localized(category, 'name', locale);
  };
  const nameCell = (product: ProductListItem) => (
    <Link
      href={`/stock/products/${product.id}`}
      className="font-semibold text-primary underline-offset-2 hover:underline"
      data-testid={`product-row-${product.id}`}
    >
      <DataText>{localized(product, 'name', locale)}</DataText>
    </Link>
  );
  const priceCell = (product: ProductListItem) =>
    product.is_sellable && product.sell_price_amount !== null ? (
      <MoneyText amount={moneyFromWire(product.sell_price_amount)} />
    ) : (
      <span className="text-muted-foreground">{t('list.shopUse')}</span>
    );
  const quantityCell = (product: ProductListItem) => {
    const { stock } = product;
    if (stock === null) return NOTHING;
    return (
      <span className="flex items-center justify-end gap-2">
        {stock.state === StockState.NEGATIVE ? <FlagChip flag="negative_stock" /> : null}
        {stock.state === StockState.LOW ? <FlagChip flag="low_stock" /> : null}
        <span className="font-semibold tabular-nums" data-testid={`product-quantity-${product.id}`}>
          {quantityText(stock.quantity_on_hand)}
        </span>
      </span>
    );
  };
  // AD-CMP-05 master data: ACTIVE has no badge; INACTIVE and archived the muted one.
  const badge = (product: ProductListItem) => {
    if (product.archived_at !== null) return <StatusBadge table="products" state="ARCHIVED" />;
    return product.status === ProductStatus.INACTIVE ? (
      <StatusBadge table="products" code={product.status} />
    ) : null;
  };
  const thresholdText = (product: ProductListItem) =>
    product.default_low_stock_threshold === null
      ? NOTHING
      : String(product.default_low_stock_threshold);

  const columns: readonly DataTableColumn<ProductListItem>[] = [
    { key: 'name', header: t('list.column.name'), kind: 'custom', render: nameCell },
    {
      key: 'category',
      header: t('list.column.category'),
      kind: 'text',
      value: (product) => categoryName(product.category_id),
    },
    {
      key: 'sku',
      header: t('list.column.sku'),
      kind: 'text',
      value: (product) => product.sku ?? NOTHING,
    },
    { key: 'price', header: t('list.column.price'), kind: 'custom', render: priceCell },
    {
      key: 'threshold',
      header: t('list.column.threshold'),
      kind: 'text',
      value: thresholdText,
    },
    ...(withStock
      ? [
          {
            key: 'quantity',
            header: t('list.column.quantity'),
            kind: 'custom' as const,
            render: quantityCell,
          },
        ]
      : []),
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
    const filtered =
      filters.q.trim() !== '' ||
      filters.categoryId !== undefined ||
      sellable !== undefined ||
      archived ||
      (filter.status ?? []).length > 0;
    content = <EmptyState title={filtered ? t('list.emptyFiltered') : t('list.empty')} />;
  } else {
    content = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(product) => product.id}
          card={(product) => ({
            fields: [
              nameCell(product),
              <DataText key="category">
                {[categoryName(product.category_id), product.sku]
                  .filter((x) => x !== null)
                  .join(' · ')}
              </DataText>,
              <span key="price" className="flex flex-wrap items-center gap-2">
                {priceCell(product)}
                {withStock ? quantityCell(product) : null}
              </span>,
              <span key="status">{badge(product)}</span>,
            ],
          })}
          userId={me?.user.id ?? ''}
          storageKey="stock-products"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="products-list">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        primary={{
          label: t('new'),
          allowed: access.create,
          onPress: () => router.push('/stock/products/new'),
          testId: 'product-new',
        }}
        filterBar={
          <div className="flex flex-col gap-3">
            <FilterBar
              value={filter}
              onChange={setFilter}
              search={{ placeholder: t('search') }}
              presets={[]}
              statuses={{ table: 'products', codes: STATUS_CODES }}
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('filter.sale')}>
              <ChipToggle
                pressed={sellable === true}
                onPress={() => setSellable(sellable === true ? undefined : true)}
                testId="products-sold"
              >
                {t('field.sellable.sold')}
              </ChipToggle>
              <ChipToggle
                pressed={sellable === false}
                onPress={() => setSellable(sellable === false ? undefined : false)}
                testId="products-shop-use"
              >
                {t('field.sellable.shopUse')}
              </ChipToggle>
            </div>
            {categories.length > 1 ? (
              <div className="flex flex-wrap gap-2" role="group" aria-label={t('filter.category')}>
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
                checked={archived}
                onChange={setArchived}
                aria-labelledby={switchLabel}
                data-testid="products-archived"
              />
              <span id={switchLabel} className="text-sm">
                {t('list.showArchived')}
              </span>
            </div>
          </div>
        }
      />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid gap-4">{content}</div>
        <CategoryPanel access={access} />
      </div>
    </div>
  );
}

/** The page: without a product code the forbidden page, and no request is made. */
export function ProductsScreen() {
  const access = useProductAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <ProductsList />;
}
