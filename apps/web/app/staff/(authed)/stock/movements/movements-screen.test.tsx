// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { MovementType } from '@point/shared';
import { ALL_BRANCHES } from '@point/ui';

import { renderPos } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import {
  AUNG,
  CATEGORIES,
  HNIN,
  REASONS,
  STOCK_IDS,
  USERS,
  VIEWER,
  movementOf,
  stockFetch,
} from '../../../../../test/stock-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-stock-levels-usage task 7.1 — spec "The Movements screen lists the ledger and recomputes for `stock.update`
// holders" (AD-STK-02 · AD-LIST-05 · AD-CONF-01 · AD-NAV-06 · design D14): the columns with the signed
// quantity and the balance after, the filters in the request, the reference links, the drawer, *Recompute*
// behind a confirmation with its result line, *New adjustment* by grant, and the refused page.
let search = new URLSearchParams();
let chosenBranch = STOCK_IDS.B3 as string;
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/movements',
  useSearchParams: () => search,
}));
vi.mock('../../../../../lib/session/branch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../../../lib/session/branch')>();
  return {
    ...original,
    useBranch: () => ({
      branchId: chosenBranch,
      setBranchId: vi.fn(),
      startBranch: { id: STOCK_IDS.B3, name_mm: 'ပွိုင့် ၃', name_en: 'Point 3.0' },
    }),
  };
});
const { MovementsScreen } = await import('./movements-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  chosenBranch = STOCK_IDS.B3;
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const M2 = '0199a3f2-0000-7000-8020-000000000002';
const M1 = '0199a3f2-0000-7000-8020-000000000001';
const M0 = '0199a3f2-0000-7000-8020-000000000000';
const SALE = '0199a3f2-0000-7000-8030-000000000001';

// Pomade at B3: two usages after the opening count (spec "Pomade at B3 after two usages").
const MOVEMENTS = [
  movementOf(M2, 'POMADE', {
    balance_after: 3,
    occurred_at: '2026-10-05T11:00:00.000+06:30',
    adjustment_reason: {
      id: STOCK_IDS.ENTRY_ERROR,
      name_mm: 'ရိုက်မှား',
      name_en: 'Entry error',
    },
    note: 'Box found in the store room',
  }),
  movementOf(M1, 'POMADE', {
    movement_type: MovementType.SALE_OUT,
    balance_after: 4,
    reference: { type: 'sale', id: SALE, item_id: M0, label: 'B3-2026-OCT-00001' },
  }),
  movementOf(M0, 'POMADE', {
    movement_type: MovementType.COUNT_ADJUST,
    quantity_delta: 5,
    balance_after: 5,
    occurred_at: '2026-10-01T09:00:00.000+06:30',
    recorded_by: { user_id: USERS.HNIN, display_name: 'Ma Hnin' },
    reference: { type: 'count', id: SALE, item_id: M0, label: null },
  }),
];

function routes(extra: Parameters<typeof stockFetch>[1] = {}) {
  return stockFetch(fetchMock, {
    'GET /stock-movements': () =>
      json(200, { items: MOVEMENTS, next_cursor: null, total: MOVEMENTS.length }),
    'GET /product-categories': () => json(200, CATEGORIES),
    'GET /stock-adjustment-reasons': () => json(200, REASONS),
    'GET /products/picker': () => json(200, { items: [] }),
    ...extra,
  });
}

describe('Movements', () => {
  it('Scenario: Pomade at B3 — newest first with the signed quantity, the type and the balance after', async () => {
    const calls = routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    expect(screen.getByTestId(`movement-quantity-${M2}`).textContent).toBe('−1');
    expect(screen.getByTestId(`movement-quantity-${M0}`).textContent).toBe('+5');
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('Used up').length).toBeGreaterThan(0);
    expect(within(table).getByText('Sale')).toBeTruthy();
    expect(within(table).getByText('Count adjustment')).toBeTruthy();
    expect(within(table).getByText('Entry error')).toBeTruthy();
    expect(within(table).getByText('Box found in the store room')).toBeTruthy();
    const first = calls.find((call) => call.url.pathname.endsWith('/stock-movements'));
    expect(first?.url.searchParams.get('branch_id')).toBe(STOCK_IDS.B3);
    expect(first?.url.searchParams.get('limit')).toBe('25');
  });

  it('the reference is a link: a receipt to its sale, a count to its page, no reference a dash', async () => {
    routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M1}`);
    const sale = screen.getByTestId('movement-reference-sale');
    expect(sale.textContent).toBe('B3-2026-OCT-00001');
    expect(sale.getAttribute('href')).toBe(`/sales/${SALE}`);
    const count = screen.getByTestId('movement-reference-count');
    expect(count.textContent).toBe('Stock count');
    expect(count.getAttribute('href')).toBe(`/stock/counts/${SALE}`);
  });

  it('Scenario: Filter by type and date — the request carries them from the address', async () => {
    search = new URLSearchParams({
      type: '6',
      from: '2026-10-05',
      to: '2026-10-05',
      product: STOCK_IDS.POMADE,
      by: USERS.AUNG,
    });
    const calls = routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    const query = calls.find((call) => call.url.pathname.endsWith('/stock-movements'))?.url
      .searchParams;
    expect(query?.getAll('type')).toStrictEqual(['6']);
    expect(query?.get('from')).toBe('2026-10-05');
    expect(query?.get('to')).toBe('2026-10-05');
    expect(query?.get('product_id')).toBe(STOCK_IDS.POMADE);
    expect(query?.get('recorded_by_user_id')).toBe(USERS.AUNG);
    expect(screen.getByTestId('movements-type-6').getAttribute('aria-pressed')).toBe('true');
  });

  it('a type chip filters the list again from page 1', async () => {
    const calls = routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    fireEvent.click(screen.getByTestId('movements-type-8'));
    await waitFor(() => expect(calls.at(-1)?.url.searchParams.getAll('type')).toStrictEqual(['8']));
  });

  it('the recorders seen on the page become the "Recorded by" choices', async () => {
    const calls = routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    fireEvent.click(await screen.findByTestId(`movements-recorder-${USERS.HNIN}`));
    await waitFor(() =>
      expect(calls.at(-1)?.url.searchParams.get('recorded_by_user_id')).toBe(USERS.HNIN),
    );
  });

  it('Scenario: a row opens its movement in a drawer', async () => {
    routes({ [`GET /stock-movements/${M2}`]: () => json(200, MOVEMENTS[0]) });
    renderPos(<MovementsScreen />, { me: HNIN });
    const row = await screen.findByTestId(`movement-row-${M2}`);
    fireEvent.click(row);
    const drawer = await screen.findByTestId('movement-drawer');
    expect(within(drawer).getByText('Pomade')).toBeTruthy();
    expect(within(drawer).getByText('Ko Aung')).toBeTruthy();
    expect(within(drawer).getByText('Box found in the store room')).toBeTruthy();
    expect(window.location.search).toContain('drawer=movement:');
  });

  it('Scenario: The movement link — /stock/movements/<id> opens with that drawer', async () => {
    routes({ [`GET /stock-movements/${M0}`]: () => json(200, MOVEMENTS[2]) });
    renderPos(<MovementsScreen openId={M0} />, { me: HNIN });
    const drawer = await screen.findByTestId('movement-drawer');
    expect(within(drawer).getByText('Count adjustment')).toBeTruthy();
  });

  it('an unknown movement shows the problem in the drawer', async () => {
    routes({
      'GET /stock-movements': () => json(200, { items: [], next_cursor: null, total: 0 }),
    });
    renderPos(<MovementsScreen openId={M0} />, { me: HNIN });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByTestId('movement-drawer')).toBeNull();
  });

  it('Scenario: Recompute after the mismatch alert — asks first, then "Checked 3 · fixed 1"', async () => {
    const calls = routes({
      'POST /stock-levels/recompute': () => json(200, { checked: 3, mismatches: [], fixed: 1 }),
    });
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    fireEvent.click(screen.getByTestId('movements-recompute'));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/No movement is added/)).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recompute' }));
    expect((await screen.findByTestId('recompute-result')).textContent).toBe('Checked 3 · fixed 1');
    const post = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toStrictEqual({ branch_id: STOCK_IDS.B3 });
  });

  it('with All branches the recompute names no branch', async () => {
    chosenBranch = ALL_BRANCHES;
    const calls = routes({
      'POST /stock-levels/recompute': () => json(200, { checked: 3, mismatches: [], fixed: 0 }),
    });
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    expect(calls[0]?.url.searchParams.has('branch_id')).toBe(false);
    expect(screen.queryByTestId('movements-new-adjustment')).toBeNull();
    fireEvent.click(screen.getByTestId('movements-recompute'));
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Recompute' }),
    );
    await screen.findByTestId('recompute-result');
    const post = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(String(post?.init?.body))).toStrictEqual({});
  });

  it('Scenario: New adjustment opens the adjustment dialog for the chosen branch', async () => {
    routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    fireEvent.click(screen.getByTestId('movements-new-adjustment'));
    expect(await screen.findByTestId('adjustment-dialog')).toBeTruthy();
  });

  it('Scenario: A barber cannot recompute and cannot adjust — neither action is shown', async () => {
    routes();
    renderPos(<MovementsScreen />, { me: AUNG });
    await screen.findByTestId(`movement-row-${M2}`);
    expect(screen.queryByTestId('movements-recompute')).toBeNull();
    expect(screen.queryByTestId('movements-new-adjustment')).toBeNull();
  });

  it('an empty ledger says so', async () => {
    routes({
      'GET /stock-movements': () => json(200, { items: [], next_cursor: null, total: 0 }),
    });
    renderPos(<MovementsScreen />, { me: HNIN });
    expect(await screen.findByText('No movements to show yet.')).toBeTruthy();
  });

  it('Scenario: No stock code — the 403 page and no request', () => {
    const calls = routes();
    renderPos(<MovementsScreen />, { me: VIEWER });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('a phone shows cards, one per movement', async () => {
    mockViewport(360);
    routes();
    renderPos(<MovementsScreen />, { me: HNIN });
    await screen.findByTestId(`movement-row-${M2}`);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByTestId(`movement-quantity-${M2}`).textContent).toBe('−1');
  });
});
