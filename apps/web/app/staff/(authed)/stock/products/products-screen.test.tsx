// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProductStatus } from '@point/shared';

import {
  CATALOGUE_IDS,
  CATEGORIES,
  PEOPLE,
  listItemOf,
  stockOf,
} from '../../../../../test/catalogue-fixtures';
import { renderPos } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';
import { stockFetch } from '../../../../../test/stock-fixtures';

// add-product-catalogue task 7.3 — spec "The products screen and its category panel" (AD-STK-01 · AD-LIST-01 /
// 02 / 05 · AD-CMP-05 / 06 · AD-PERM-02 · AD-STATE-01 … 04 · design D11): the management list with its filters
// in the address, price `12,000 Ks` or "Shop use", the badges, the quantity of the chosen branch with its
// flags, the read-only list of the Manager and the forbidden page of the barber.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/products',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const { ProductsScreen } = await import('./products-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/stock/products');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const page = (...items: ReturnType<typeof listItemOf>[]) => ({
  items,
  next_cursor: null,
  total: items.length,
});
const calls = (method = 'GET') =>
  fetchMock.mock.calls
    .filter(([, init]) => (init?.method ?? 'GET') === method)
    .map(([url]) => new URL(String(url), 'http://x'));
const lastList = () =>
  calls()
    .filter((url) => url.pathname === '/api/v1/products')
    .at(-1) ?? new URL('http://x');
/** The API as the screen sees it: every category read answers the three categories, the list the items. */
const route = (
  items: ReturnType<typeof listItemOf>[],
  extra: Parameters<typeof stockFetch>[1] = {},
) =>
  stockFetch(fetchMock, {
    'GET /product-categories': () => json(200, { items: CATEGORIES }),
    'GET /products': () => json(200, page(...items)),
    ...extra,
  });
const POMADE = listItemOf('POMADE');
const SHAMPOO = listItemOf('SHAMPOO');
const ready = () => screen.findByTestId(`product-row-${CATALOGUE_IDS.POMADE}`);
const rowOf = (id: string) => screen.getByTestId(`product-row-${id}`).closest('tr') as HTMLElement;

describe('Stock › Products — the list', () => {
  it('Scenario: the Admin’s list at B3 — Pomade 12,000 Ks, quantity 3 with Low stock; Shampoo is Shop use', async () => {
    route([
      listItemOf('POMADE', { stock: stockOf(3) }),
      listItemOf('SHAMPOO', { stock: stockOf(-1, { effective_threshold: 2 }) }),
    ]);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    await ready();
    const pomade = rowOf(CATALOGUE_IDS.POMADE);
    expect(within(pomade).getByText('12,000 Ks')).toBeTruthy();
    expect(within(pomade).getByText('PMD-001')).toBeTruthy();
    expect(within(pomade).getByText('Styling')).toBeTruthy();
    expect(within(pomade).getByTestId(`product-quantity-${CATALOGUE_IDS.POMADE}`).textContent).toBe(
      '3',
    );
    expect(within(pomade).getByText('Low stock')).toBeTruthy();
    const shampoo = rowOf(CATALOGUE_IDS.SHAMPOO);
    expect(within(shampoo).getByText('Shop use')).toBeTruthy();
    expect(
      within(shampoo).getByTestId(`product-quantity-${CATALOGUE_IDS.SHAMPOO}`).textContent,
    ).toBe('−1');
    expect(within(shampoo).getByText('Negative stock')).toBeTruthy();
    expect(lastList().searchParams.get('branch_id')).toBe(CATALOGUE_IDS.B3);
    expect(screen.getByTestId('product-new').textContent).toBe('Add product');
  });

  it('shows the names in Myanmar, and the Myanmar name when the English one is empty', async () => {
    route([POMADE, listItemOf('SHAMPOO', { name_en: null })]);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin, locale: 'en' });
    await ready();
    expect(screen.getByTestId(`product-row-${CATALOGUE_IDS.POMADE}`).textContent).toBe('Pomade');
    expect(screen.getByTestId(`product-row-${CATALOGUE_IDS.SHAMPOO}`).textContent).toBe(
      'ခေါင်းလျှော်ရည်',
    );
  });

  it('an ACTIVE product has no badge; an INACTIVE and an archived one have the muted badge', async () => {
    route([
      POMADE,
      listItemOf('SHAMPOO', { status: ProductStatus.INACTIVE }),
      listItemOf('HAIR_COLOUR_BLACK', { archived_at: '2026-10-02T09:00:00.000+06:30' }),
    ]);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    await ready();
    expect(rowOf(CATALOGUE_IDS.POMADE).querySelector('[data-slot="status-badge"]')).toBeNull();
    expect(within(rowOf(CATALOGUE_IDS.SHAMPOO)).getByText('Inactive')).toBeTruthy();
    expect(within(rowOf(CATALOGUE_IDS.HAIR_COLOUR_BLACK)).getByText('Archived')).toBeTruthy();
  });

  it('Scenario: the Manager’s read-only list — no Add product, no category control, no row action', async () => {
    route([POMADE]);
    renderPos(<ProductsScreen />, { me: PEOPLE.hnin });
    await ready();
    expect(screen.queryByTestId('product-new')).toBeNull();
    expect(screen.queryByTestId('category-new')).toBeNull();
    expect(screen.queryByTestId('reorder-handle')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save order' })).toBeNull();
  });

  it('a branch-scope editor is read-only too: the codes are not at company scope', async () => {
    route([POMADE]);
    renderPos(<ProductsScreen />, { me: PEOPLE.editor });
    await ready();
    expect(screen.queryByTestId('product-new')).toBeNull();
    expect(screen.queryByTestId('category-new')).toBeNull();
  });

  it('Scenario: the barber opens /stock/products — the forbidden page, nothing requested', () => {
    renderPos(<ProductsScreen />, { me: PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Add product opens the new product page', async () => {
    route([POMADE]);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('product-new'));
    expect(push).toHaveBeenCalledWith('/stock/products/new');
  });

  it('a failed load shows the error with Retry; an empty list says so', async () => {
    route([], { 'GET /products': () => json(500, problem(500, 'internal_error')) });
    const { unmount } = renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
    unmount();
    route([]);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    expect(await screen.findByText('No products yet.')).toBeTruthy();
  });
});

describe('Stock › Products — the filters', () => {
  it('Show archived, Sold / Shop use and the category go to the request and to the address', async () => {
    route([POMADE]);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByTestId('products-archived'));
    fireEvent.click(screen.getByTestId('products-sold'));
    fireEvent.click(screen.getByRole('button', { name: 'Hair care' }));
    await waitFor(() => {
      const query = lastList().searchParams;
      expect(query.get('include_archived')).toBe('true');
      expect(query.get('sellable')).toBe('true');
      expect(query.get('category_id')).toBe(CATALOGUE_IDS.HAIR_CARE);
    });
    expect(window.location.search).toContain('include_archived=true');
    expect(window.location.search).toContain(`category_id=${CATALOGUE_IDS.HAIR_CARE}`);
    expect(window.location.search).toContain('sellable=true');
  });

  it('the status chips and the search text keep the other parameters of the address', async () => {
    route([POMADE]);
    window.history.replaceState(null, '', '/stock/products?category_id=' + CATALOGUE_IDS.STYLING);
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pom' } });
    await waitFor(() => expect(lastList().searchParams.get('q')).toBe('pom'));
    expect(lastList().searchParams.get('category_id')).toBe(CATALOGUE_IDS.STYLING);
    expect(window.location.search).toContain('q=pom');
    expect(window.location.search).toContain(`category_id=${CATALOGUE_IDS.STYLING}`);
  });

  it('Next asks for the following page with the cursor', async () => {
    route([POMADE], {
      'GET /products': () => json(200, { items: [POMADE], next_cursor: 'abc', total: 30 }),
    });
    renderPos(<ProductsScreen />, { me: PEOPLE.kyawZin });
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(lastList().searchParams.get('cursor')).toBe('abc'));
  });
});
