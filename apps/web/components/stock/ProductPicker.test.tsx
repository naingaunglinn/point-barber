// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { mockViewport } from '../../test/viewport';
import { renderPos } from '../../test/pos-render';
import { json } from '../../test/render';
import { CATEGORIES, HNIN, STOCK_IDS, pickOf, stockFetch } from '../../test/stock-fixtures';

// add-stock-levels-usage task 6.3 — the shared product picker (design D8 · D14 · AD-POS-04 · AD-STK-05): rows
// with the quantity at the branch and its flag, "Recent", search ("Name or SKU") and the category chips.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => new URLSearchParams(),
}));
const { ProductPicker } = await import('./ProductPicker');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROWS = [
  pickOf('POMADE', { recent: true, quantity_on_hand: -1, state: 'negative' }),
  pickOf('SHAMPOO', { quantity_on_hand: 2, state: 'low' }),
  pickOf('HAIR_COLOUR_BLACK', { quantity_on_hand: 3 }),
];

function setup() {
  const calls = stockFetch(fetchMock, {
    'GET /products/picker': () => json(200, { items: ROWS }),
    'GET /product-categories': () => json(200, CATEGORIES),
  });
  const onPick = vi.fn();
  renderPos(<ProductPicker branchId={STOCK_IDS.B3} purpose="usage" onPick={onPick} />, {
    me: HNIN,
  });
  return { calls, onPick };
}

describe('ProductPicker', () => {
  it('lists each product with its quantity, its flag and Recent; choosing one reports it', async () => {
    const { calls, onPick } = setup();
    const pomade = await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    expect(pomade.textContent).toContain('Pomade');
    expect(pomade.textContent).toContain('PMD-001');
    expect(pomade.textContent).toContain('−1');
    expect(pomade.textContent).toContain('Negative stock');
    expect(pomade.textContent).toContain('Recent');
    expect(screen.getByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`).textContent).toContain(
      'Low stock',
    );
    expect(
      screen.getByTestId(`picker-row-${STOCK_IDS.HAIR_COLOUR_BLACK}`).textContent,
    ).not.toContain('stock');
    const first = calls.find((call) => call.url.pathname.endsWith('/products/picker'));
    expect(first?.url.searchParams.get('branch_id')).toBe(STOCK_IDS.B3);
    expect(first?.url.searchParams.get('purpose')).toBe('usage');
    fireEvent.click(pomade);
    expect(onPick).toHaveBeenCalledWith(expect.objectContaining({ id: STOCK_IDS.POMADE }));
  });

  it('searches 300 ms after the last key and filters by category', async () => {
    const { calls } = setup();
    await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'pmd' } });
    await waitFor(() =>
      expect(calls.some((call) => call.url.searchParams.get('q') === 'pmd')).toBe(true),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Hair care' }));
    await waitFor(() =>
      expect(
        calls.some((call) => call.url.searchParams.get('category_id') === STOCK_IDS.HAIR_CARE),
      ).toBe(true),
    );
  });

  it('says so when nothing matches', async () => {
    stockFetch(fetchMock, {
      'GET /products/picker': () => json(200, { items: [] }),
      'GET /product-categories': () => json(200, CATEGORIES),
    });
    renderPos(<ProductPicker branchId={STOCK_IDS.B3} purpose="adjust" onPick={vi.fn()} />, {
      me: HNIN,
    });
    expect(await screen.findByText('No product matches.')).toBeTruthy();
  });

  // add-stock-counts task 6.4 — spec "The counter does not see the system quantity while counting": the API
  // answers `quantity_on_hand` for every purpose, so the rows of the count's picker hide it and the flags.
  it('purpose count: shows no quantity and no flag, so the counter stays blind', async () => {
    stockFetch(fetchMock, {
      'GET /products/picker': () => json(200, { items: ROWS }),
      'GET /product-categories': () => json(200, CATEGORIES),
    });
    renderPos(<ProductPicker branchId={STOCK_IDS.B3} purpose="count" onPick={vi.fn()} />, {
      me: HNIN,
    });
    const pomade = await screen.findByTestId(`picker-row-${STOCK_IDS.POMADE}`);
    expect(pomade.textContent).toContain('Pomade');
    expect(pomade.textContent).not.toContain('−1');
    expect(pomade.textContent).not.toContain('Negative stock');
    const shampoo = screen.getByTestId(`picker-row-${STOCK_IDS.SHAMPOO}`);
    expect(shampoo.textContent).not.toContain('Low stock');
    expect(shampoo.textContent).not.toMatch(/\b2\b/);
    expect(screen.getByTestId(`picker-row-${STOCK_IDS.HAIR_COLOUR_BLACK}`).textContent).not.toMatch(
      /\b3\b/,
    );
  });
});
