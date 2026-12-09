'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import type { Locale } from '@point/i18n';
import { type Product, ProductStatus, localized, moneyFromWire } from '@point/shared';
import {
  DataText,
  ErrorState,
  MoneyText,
  PageHeader,
  Skeleton,
  StatusBadge,
  useGuardedRouter,
} from '@point/ui';

import { useProductArchive } from '../../../../../../components/products/ProductArchive';
import { ProductForm } from '../../../../../../components/products/ProductForm';
import { ProductStock } from '../../../../../../components/products/ProductStock';
import { LastPurchaseCost } from '../../../../../../components/purchases/LastPurchaseCost';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { useProductAccess } from '../../../../../../lib/products/access';
import {
  type ProductFormValues,
  editedMembers,
  productValues,
  updateFormSchema,
} from '../../../../../../lib/products/form-values';
import { useProduct, useUpdateProduct } from '../../../../../../lib/products/queries';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';
import { useProductCategories } from '../../../../../../lib/stock/queries';
import { PURCHASES_REALTIME_MAP } from '../../../../../../lib/realtime/purchases-map';
import { useRealtime } from '../../../../../../lib/realtime/use-realtime';

// /stock/products/[id] — a product (add-product-catalogue spec "The product page creates and edits a product
// with the messages at the fields" · AD-STK-01 · AD-DET-01 · AD-FORM-08 · AD-RT-02 · AD-PERM-02 · AD-STATE-01
// … 04 · design D11b): the header shows the name, the SKU and the muted badge of an INACTIVE or archived
// product (an ACTIVE one has none), Archive behind the ⋮ and Restore for company-scope `product.delete`. With
// company-scope `product.update` the form edits an unarchived product — Save sends only the changed members and
// the `updated_at` the form loaded (API-IDEM-04), otherwise every value is text — and "Stock by branch" shows
// the rows of `branches[]`. Without a product code the forbidden page; an unknown id is the API's 404. A failed
// first load shows the error state with Retry; a failed load in the background (window focus) keeps the
// product already shown, so the form and what was typed into it stay. "Last purchase cost" (add-purchases spec
// "The product page and the count review show the cost when it is given" · PU8 ★) follows the values, in both
// modes, when `last_unit_cost_amount` is not null.

/** Loads the product again; a failed load throws, and the form's alert shows it. */
type Reload = () => Promise<Product>;

/**
 * The form of a product the user may change. It edits the product as it was opened — the header and the stock
 * follow the live product, the form keeps the user's input and sends the `updated_at` it loaded, so an edit
 * made meanwhile by someone else answers 409 `conflict` (AD-RT-02). A save or Reload starts it again from the
 * product the API answered; so does a newer product while the form holds no edit.
 */
function Editor({ product, reload }: Readonly<{ product: Product; reload: Reload }>) {
  const router = useGuardedRouter();
  const update = useUpdateProduct(product.id);
  const categories = useProductCategories();
  const [base, setBase] = useState(product);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [typed, setTyped] = useState<Partial<ProductFormValues> | undefined>(undefined);
  const stored = useMemo(() => productValues(base), [base]);
  const schema = useMemo(
    () => updateFormSchema(stored, base.updated_at),
    [stored, base.updated_at],
  );
  const restart = (next: Product, keep?: Partial<ProductFormValues>) => {
    setBase(next);
    setTyped(keep);
    setVersion((value) => value + 1);
    setDirty(false);
  };
  useEffect(() => {
    if (!dirty && product.updated_at !== base.updated_at) restart(product);
  });
  return (
    <ProductForm
      key={version}
      product={base}
      defaultValues={stored}
      schema={schema}
      categories={categories.data ?? []}
      save={(body) => update.mutateAsync(body)}
      onSaved={restart}
      onCancel={() => router.push('/stock/products')}
      onDirtyChange={setDirty}
      typed={typed}
      onReload={async (values) => restart(await reload(), editedMembers(values, stored))}
    />
  );
}

/** The values of a product the user may not change (read-only, or archived) as text. */
function Values({ product }: Readonly<{ product: Product }>) {
  const t = useTranslations('products');
  const locale = useLocale() as Locale;
  const rows: readonly (readonly [string, React.ReactNode])[] = [
    [
      t('field.category'),
      <DataText key="c">{localized(product.category, 'name', locale)}</DataText>,
    ],
    [t('field.name'), <DataText key="n">{localized(product, 'name', locale)}</DataText>],
    [t('field.sku'), product.sku ?? '–'],
    [t('field.sale'), product.is_sellable ? t('field.sellable.sold') : t('field.sellable.shopUse')],
    ...(product.sell_price_amount === null
      ? []
      : ([
          [
            t('field.sellPrice'),
            <MoneyText key="p" amount={moneyFromWire(product.sell_price_amount)} />,
          ],
        ] as const)),
    [
      t('field.threshold'),
      product.default_low_stock_threshold === null ? '–' : product.default_low_stock_threshold,
    ],
  ];
  return (
    <dl className="grid max-w-[720px] gap-3" data-testid="product-values">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-0.5">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Detail({ product, reload }: Readonly<{ product: Product; reload: Reload }>) {
  const locale = useLocale() as Locale;
  const access = useProductAccess();
  const archive = useProductArchive(product);
  const name = localized(product, 'name', locale);
  const archived = product.archived_at !== null;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="product-detail">
      <title>{name}</title>
      <PageHeader
        title={name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {product.sku === null ? null : <DataText>{product.sku}</DataText>}
            {archived ? (
              <StatusBadge table="products" state="ARCHIVED" />
            ) : product.status === ProductStatus.INACTIVE ? (
              <StatusBadge table="products" code={product.status} />
            ) : null}
          </span>
        }
        secondary={archive.actions}
      />
      {archive.alert}
      {access.update && !archived ? (
        <Editor product={product} reload={reload} />
      ) : (
        <Values product={product} />
      )}
      {product.last_unit_cost_amount === null ? null : (
        <dl className="grid max-w-[720px] gap-3" data-testid="product-last-cost">
          <LastPurchaseCost amount={product.last_unit_cost_amount} />
        </dl>
      )}
      <ProductStock branches={product.branches} />
      {archive.dialog}
    </div>
  );
}

export function ProductScreen({ id }: Readonly<{ id: string }>) {
  useRealtime(PURCHASES_REALTIME_MAP);
  const access = useProductAccess();
  const product = useProduct(id, access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  if (product.data === undefined && product.isError) {
    const { code, request_id } = screenProblem(product.error);
    return (
      <MainQueryState error={product.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => product.refetch()}
        />
      </MainQueryState>
    );
  }
  if (product.data === undefined) {
    return (
      <div aria-busy="true" data-testid="product-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  }
  // A failed load keeps the cached product in `data` (TanStack Query v5), so Reload throws instead: the form
  // then keeps its input, the conflict banner its Reload, and the alert says why.
  const reload = async () => {
    const { data } = await product.refetch({ throwOnError: true });
    if (data === undefined) throw new Error('GET /v1/products/:id answered no product');
    return data;
  };
  return <Detail product={product.data} reload={reload} />;
}
