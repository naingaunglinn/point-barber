// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CATALOGUE_IDS, supplierOf } from '../../test/catalogue-fixtures';
import { json } from '../../test/render';
import { catalogueKeys } from './products.keys';
import { useCreateCategory } from './queries';
import { useCreateSupplier } from '../suppliers/queries';

// add-product-catalogue task 7.2 — the query keys of design D11 and the invalidation after an own write (AD-PERF-03).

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

  it('a supplier write reloads the suppliers (the list and the drawer)', async () => {
    fetchMock.mockResolvedValue(json(201, supplierOf('SHWE_HLA')));
    const { wrapper, invalidated } = setup();
    const { result } = renderHook(() => useCreateSupplier(), { wrapper });
    result.current.mutate({ name: 'Golden Comb Supplies' });
    await waitFor(() => expect(invalidated).toHaveBeenCalledTimes(1));
    expect(roots(invalidated)).toStrictEqual(['suppliers']);
  });
});
