// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';
import {
  AUNG,
  CATEGORIES,
  HNIN,
  STOCK_IDS,
  VIEWER,
  levelOf,
  stockFetch,
} from '../../../../../test/stock-fixtures';

// add-stock-levels-usage task 6.4 — spec "The Stock levels screen shows quantities with their flags and the
// manager's actions" (AD-STK-01 · AD-CMP-06 · AD-LIST-05 · AD-PERM-02 · design D14): the flags, Set threshold and
// Adjust by grant, the filters in the request, the notification link and the refused page.
let search = new URLSearchParams();
const setBranchId = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => search,
}));
vi.mock('../../../../../lib/session/branch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../../../lib/session/branch')>();
  return {
    ...original,
    useBranch: () => ({ branchId: STOCK_IDS.B3, setBranchId, startBranch: null }),
  };
});
const { StockLevelsScreen } = await import('./levels-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  setBranchId.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const LEVELS = [
  levelOf('SHAMPOO', { quantity_on_hand: 2, effective_threshold: 2 }),
  levelOf('HAIR_COLOUR_BLACK', { quantity_on_hand: 3, effective_threshold: 2 }),
  levelOf('POMADE', {
    quantity_on_hand: -1,
    low_stock_threshold: 6,
    effective_threshold: 6,
    incoming_quantity: 2,
  }),
];

function routes() {
  return stockFetch(fetchMock, {
    'GET /stock-levels': () => json(200, { items: LEVELS, next_cursor: null, total: 3 }),
    'GET /product-categories': () => json(200, CATEGORIES),
  });
}

describe('Stock levels', () => {
  it('Scenario: The manager sees the flags and both actions on each row', async () => {
    const calls = routes();
    renderPos(<StockLevelsScreen />, { me: HNIN });
    const pomade = await screen.findByTestId(`level-row-${STOCK_IDS.POMADE}`);
    expect(pomade).toBeTruthy();
    const quantity = screen.getAllByTestId(`level-quantity-${STOCK_IDS.POMADE}`)[0];
    expect(quantity?.textContent).toBe('−1');
    expect(screen.getAllByText('Negative stock').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Low stock').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Branch').length).toBeGreaterThan(0);
    for (const id of [STOCK_IDS.POMADE, STOCK_IDS.SHAMPOO]) {
      expect(screen.getAllByTestId(`set-threshold-${id}`).length).toBeGreaterThan(0);
      expect(screen.getAllByTestId(`adjust-${id}`).length).toBeGreaterThan(0);
    }
    const first = calls.find((call) => call.url.pathname.endsWith('/stock-levels'));
    expect(first?.url.searchParams.get('branch_id')).toBe(STOCK_IDS.B3);
    expect(first?.url.searchParams.get('limit')).toBe('25');
  });

  it('Scenario: The barber reads only — no Set threshold and no Adjust', async () => {
    routes();
    renderPos(<StockLevelsScreen />, { me: AUNG });
    await screen.findByTestId(`level-row-${STOCK_IDS.POMADE}`);
    expect(screen.queryAllByTestId(`set-threshold-${STOCK_IDS.POMADE}`)).toHaveLength(0);
    expect(screen.queryAllByTestId(`adjust-${STOCK_IDS.POMADE}`)).toHaveLength(0);
  });

  it('Scenario: No stock code — the 403 page and no request', () => {
    const calls = routes();
    renderPos(<StockLevelsScreen />, { me: VIEWER });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('the state chip, the Sold chip and Hide zero go into the request', async () => {
    const calls = routes();
    renderPos(<StockLevelsScreen />, { me: HNIN });
    await screen.findByTestId(`level-row-${STOCK_IDS.POMADE}`);
    fireEvent.click(screen.getByTestId('levels-state-low'));
    await waitFor(() =>
      expect(calls.some((call) => call.url.searchParams.getAll('state').includes('low'))).toBe(
        true,
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Sold' }));
    fireEvent.click(screen.getByTestId('levels-hide-zero'));
    await waitFor(() => {
      const last = calls.at(-1)?.url.searchParams;
      expect(last?.get('sellable')).toBe('true');
      expect(last?.get('include_zero')).toBe('false');
    });
  });

  it('Scenario: From the notification — the branch of the link and that product only', async () => {
    search = new URLSearchParams({ branch: STOCK_IDS.B3, product: STOCK_IDS.SHAMPOO });
    const calls = routes();
    renderPos(<StockLevelsScreen />, { me: HNIN });
    await screen.findByTestId(`level-row-${STOCK_IDS.SHAMPOO}`);
    expect(setBranchId).toHaveBeenCalledWith(STOCK_IDS.B3);
    expect(screen.queryByTestId(`level-row-${STOCK_IDS.POMADE}`)).toBeNull();
    const levels = calls.find((call) => call.url.pathname.endsWith('/stock-levels'));
    expect(levels?.url.searchParams.get('limit')).toBe('100');
  });

  it.each(['B3', 'all'])(
    "Scenario: The chip's own address ?branch=%s is not a notification link — the chip is not set from it",
    async (value) => {
      search = new URLSearchParams({ branch: value });
      routes();
      renderPos(<StockLevelsScreen />, { me: HNIN });
      await screen.findByTestId(`level-row-${STOCK_IDS.SHAMPOO}`);
      expect(setBranchId).not.toHaveBeenCalled();
    },
  );

  it('Scenario: Set threshold opens the dialog on that row; Adjust opens the adjustment dialog', async () => {
    routes();
    renderPos(<StockLevelsScreen />, { me: HNIN });
    await screen.findByTestId(`level-row-${STOCK_IDS.POMADE}`);
    fireEvent.click(screen.getAllByTestId(`set-threshold-${STOCK_IDS.POMADE}`)[0]!);
    const dialog = await screen.findByTestId('threshold-dialog');
    expect(
      within(dialog.closest('[role="dialog"]') as HTMLElement).getByText('Pomade'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getAllByTestId(`adjust-${STOCK_IDS.POMADE}`)[0]!);
    expect(await screen.findByTestId('adjustment-dialog')).toBeTruthy();
  });

  it('an empty branch says so', async () => {
    stockFetch(fetchMock, {
      'GET /stock-levels': () => json(200, { items: [], next_cursor: null, total: 0 }),
      'GET /product-categories': () => json(200, CATEGORIES),
    });
    renderPos(<StockLevelsScreen />, { me: HNIN });
    expect(await screen.findByText('No products to show for this branch yet.')).toBeTruthy();
  });
});
