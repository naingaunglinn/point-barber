// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CATALOGUE_IDS, productOf, supplierOf } from '../../test/catalogue-fixtures';
import { json } from '../../test/render';
import { catalogueKeys } from './products.keys';
import { useArchiveProduct, useCreateCategory, useUpdateProduct } from './queries';
import { useCreateSupplier } from '../suppliers/queries';

// add-product-catalogue task 7.2 — the query keys of design D11 and the invalidation after an own write
// (AD-PERF-03): `['product-categories', …]`, `['products', filters]`, `['product', id]`, `['suppliers', …]`;
// each list is loaded again after the user's own write, and a product write also reloads the categories
// (`product_count`) and the product's own page.

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidated = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { wrapper, invalidated };
}
const roots = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.map(([filter]) => (filter as { queryKey: readonly unknown[] }).queryKey[0]);

describe('the keys of the catalogue screens', () => {
  it('start with the roots of design D11', () => {
    const filters = {
      q: 'pom',
      statuses: [1],
      categoryId: undefined,
      sellable: undefined,
      includeArchived: false,
      branchId: undefined,
    };
    expect(catalogueKeys.categories(false)[0]).toBe('product-categories');
    expect(catalogueKeys.products(filters)).toStrictEqual(['products', filters]);
    expect(catalogueKeys.product('p1')).toStrictEqual(['product', 'p1']);
    expect(catalogueKeys.suppliers({ q: '', statuses: [1], includeArchived: false })[0]).toBe(
      'suppliers',
    );
    expect(catalogueKeys.supplier('s1')).toStrictEqual(['suppliers', 'one', 's1']);
  });

  it('give the management list of categories its own key, under the root that Stock levels also reads', () => {
    expect(catalogueKeys.categories(true)).not.toStrictEqual(catalogueKeys.categories(false));
    // `stockKeys.categories` is `['product-categories', 'active']`: the root invalidates it too.
    expect(catalogueKeys.categoriesRoot).toStrictEqual(['product-categories']);
  });
});

describe('invalidation after an own write', () => {
  it('a category write reloads the categories, the products and the product pages', async () => {
    fetchMock.mockResolvedValue(json(201, { id: CATALOGUE_IDS.STYLING }));
    const { wrapper, invalidated } = setup();
    const { result } = renderHook(() => useCreateCategory(), { wrapper });
    result.current.mutate({ name_mm: 'Shaving' });
    await waitFor(() => expect(invalidated).toHaveBeenCalledTimes(3));
    expect(roots(invalidated).sort()).toStrictEqual(['product', 'product-categories', 'products']);
  });

  it('a product edit and an archive reload the same three roots', async () => {
    const product = productOf('POMADE');
    fetchMock.mockResolvedValue(json(200, product));
    const { wrapper, invalidated } = setup();
    const edit = renderHook(() => useUpdateProduct(product.id), { wrapper });
    edit.result.current.mutate({
      default_low_stock_threshold: 4,
      expected_updated_at: product.updated_at,
    });
    await waitFor(() => expect(invalidated).toHaveBeenCalledTimes(3));
    invalidated.mockClear();
    const archive = renderHook(() => useArchiveProduct(product.id), { wrapper });
    archive.result.current.mutate();
    await waitFor(() => expect(invalidated).toHaveBeenCalledTimes(3));
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toStrictEqual([
      `/api/v1/products/${product.id}`,
      `/api/v1/products/${product.id}/archive`,
    ]);
  });

  it('a supplier write reloads the suppliers (the list and the drawer)', async () => {
    fetchMock.mockResolvedValue(json(201, supplierOf('SHWE_HLA')));
    const { wrapper, invalidated } = setup();
    const { result } = renderHook(() => useCreateSupplier(), { wrapper });
    result.current.mutate({ name: 'Golden Comb Supplies' });
    await waitFor(() => expect(invalidated).toHaveBeenCalledTimes(1));
    expect(roots(invalidated)).toStrictEqual(['suppliers']);
  });
});
