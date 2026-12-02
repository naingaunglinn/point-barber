'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CursorPage,
  IdsOrder,
  Product,
  ProductCategory,
  ProductCategoryCreate,
  ProductCategoryUpdate,
  ProductCreate,
  ProductListItem,
  ProductUpdate,
} from '@point/shared';

import { api } from '../api/client';
import { LIVE, usePagedQuery } from '../list/use-paged-query';
import { catalogueKeys, type ProductFilters } from './products.keys';

// The product screens' server state (add-product-catalogue design D11 · AD-STATE-01 · AD-PERF-03): no
// realtime event reaches these lists (Part 6 §11), so each is loaded again on mount and on window focus,
// and every own write invalidates the roots it changes. No write is optimistic (CG-UI-08). A product write
// also changes a category's `product_count`, and a category write the product list's category name, so the
// two roots go together.

function listPath(filters: ProductFilters, limit: number, cursor: string | null): string {
  const query = new URLSearchParams();
  if (filters.q.trim() !== '') query.set('q', filters.q.trim());
  for (const status of filters.statuses) query.append('status', String(status));
  if (filters.includeArchived) query.set('include_archived', 'true');
  if (filters.categoryId !== undefined) query.set('category_id', filters.categoryId);
  if (filters.sellable !== undefined) query.set('sellable', String(filters.sellable));
  if (filters.branchId !== undefined) query.set('branch_id', filters.branchId);
  query.set('limit', String(limit));
  if (cursor !== null) query.set('cursor', cursor);
  return `/products?${query.toString()}`;
}

/** P6.PRD.01 — a page of the management list, 25 at a time (`sort=category`, the API's default). */
export function useProductList(filters: ProductFilters) {
  return usePagedQuery<ProductListItem>({
    queryKey: catalogueKeys.products(filters),
    fetchPage: ({ limit, cursor }) =>
      api<CursorPage<ProductListItem>>(listPath(filters, limit, cursor)),
    resetKey: JSON.stringify(filters),
  });
}

/** P6.CAT.01 — the management list: ACTIVE and INACTIVE, the archived ones too when asked. */
export function useManagedCategories(includeArchived: boolean) {
  return useQuery({
    queryKey: catalogueKeys.categories(includeArchived),
    queryFn: async () => {
      const archived = includeArchived ? '&include_archived=true' : '';
      return (
        await api<{ items: ProductCategory[] }>(`/product-categories?status=0&status=1${archived}`)
      ).items;
    },
    retry: false,
    ...LIVE,
  });
}

/** P6.PRD.04 — one product with its stock by branch. */
export function useProduct(id: string) {
  return useQuery({
    queryKey: catalogueKeys.product(id),
    queryFn: () => api<Product>(`/products/${id}`),
    retry: false,
    ...LIVE,
    // The form keeps the `updated_at` it loaded (a conflict banner must be possible): a focus refetch
    // refreshes the stock section only (D11b "never a background refetch" for the form).
  });
}

function useCatalogueWrite<Body, Answer>(request: (body: Body) => Promise<Answer>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: request,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: catalogueKeys.categoriesRoot }),
        client.invalidateQueries({ queryKey: catalogueKeys.productsRoot }),
        client.invalidateQueries({ queryKey: catalogueKeys.productRoot }),
      ]);
    },
  });
}

/** P6.CAT.02 — a new category, placed last. */
export function useCreateCategory() {
  return useCatalogueWrite((body: ProductCategoryCreate) =>
    api<ProductCategory>('/product-categories', { method: 'POST', body }),
  );
}

/** P6.CAT.03 — the changed members and `expected_updated_at`. */
export function useUpdateCategory(id: string) {
  return useCatalogueWrite((body: ProductCategoryUpdate) =>
    api<ProductCategory>(`/product-categories/${id}`, { method: 'PATCH', body }),
  );
}

/** P6.CAT.04 / 05 — archive (409 `category_in_use` while products remain) and restore. */
export function useArchiveCategory() {
  return useCatalogueWrite((id: string) =>
    api<ProductCategory>(`/product-categories/${id}/archive`, { method: 'POST' }),
  );
}

export function useRestoreCategory() {
  return useCatalogueWrite((id: string) =>
    api<ProductCategory>(`/product-categories/${id}/restore`, { method: 'POST' }),
  );
}

/** P6.CAT.06 — every non-archived id in the new order. */
export function useReorderCategories() {
  return useCatalogueWrite((ids: readonly string[]) => {
    const body: IdsOrder = { ids: [...ids] };
    return api<{ items: ProductCategory[] }>('/product-categories/order', { method: 'PUT', body });
  });
}

/** P6.PRD.03 — a new product. */
export function useCreateProduct() {
  return useCatalogueWrite((body: ProductCreate) =>
    api<Product>('/products', { method: 'POST', body }),
  );
}

/** P6.PRD.05 — the changed members and `expected_updated_at`. */
export function useUpdateProduct(id: string) {
  return useCatalogueWrite((body: ProductUpdate) =>
    api<Product>(`/products/${id}`, { method: 'PATCH', body }),
  );
}

/** P6.PRD.06 / 07 — archive (409 `product_has_stock` / `product_in_open_documents`) and restore. */
export function useArchiveProduct(id: string) {
  return useCatalogueWrite((_: void) =>
    api<Product>(`/products/${id}/archive`, { method: 'POST' }),
  );
}

export function useRestoreProduct(id: string) {
  return useCatalogueWrite((_: void) =>
    api<Product>(`/products/${id}/restore`, { method: 'POST' }),
  );
}
