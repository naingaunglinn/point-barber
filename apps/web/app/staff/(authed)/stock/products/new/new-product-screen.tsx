'use client';

import { useTranslations } from 'next-intl';

import { PageHeader, useGuardedRouter } from '@point/ui';

import { ProductForm } from '../../../../../../components/products/ProductForm';
import { useProductAccess } from '../../../../../../lib/products/access';
import { createFormSchema, emptyProductValues } from '../../../../../../lib/products/form-values';
import { useCreateProduct } from '../../../../../../lib/products/queries';
import { RefusedPage } from '../../../../../../lib/session/main-query-state';
import { useProductCategories } from '../../../../../../lib/stock/queries';

// /stock/products/new — Add product (add-product-catalogue spec "The product page creates and edits a product
// with the messages at the fields" · AD-PERM-02 · design D11b): only with company-scope product.create, else
// the forbidden page. Save → P6.PRD.03 → the toast "Product added" and the new product's page. Cancel goes back
// to the list; leaving with edits asks first (the shared guard).
export function NewProductScreen() {
  const t = useTranslations('products');
  const router = useGuardedRouter();
  const access = useProductAccess();
  const create = useCreateProduct();
  const categories = useProductCategories();
  if (!access.create) return <RefusedPage code="forbidden" />;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="product-new-screen">
      <title>{t('new')}</title>
      <PageHeader title={t('new')} />
      <ProductForm
        defaultValues={emptyProductValues()}
        schema={createFormSchema}
        categories={categories.data ?? []}
        save={(body) => create.mutateAsync(body)}
        onSaved={(product) =>
          router.bypass(() => router.push(`/stock/products/${product.id}`))
        }
        onCancel={() => router.push('/stock/products')}
      />
    </div>
  );
}
