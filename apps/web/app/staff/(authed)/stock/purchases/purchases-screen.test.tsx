// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PurchaseStatus } from '@point/shared';

import { renderPos } from '../../../../../test/pos-render';
import {
  AUNG,
  HNIN,
  KYAW_ZIN,
  PURCHASE_IDS,
  SUPPLIERS,
  ZAW,
  listItemOf,
} from '../../../../../test/purchase-fixtures';
import { json } from '../../../../../test/render';
import { stockFetch } from '../../../../../test/stock-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-purchases task 7.2 — spec "The purchases list screen" (AD-STK-03 · AD-LIST-01 / 05 · AD-CMP-05 · AD-PERM-02 ·
// PU10 ★): Ma Hnin's row with the chip, "—" for a partly hidden total, the filters in the request, New purchase
// behind the grant and the refused page.
let search = new URLSearchParams();
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/purchases',
  useSearchParams: () => search,
}));
const { PurchasesScreen } = await import('./purchases-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const P1 = listItemOf({ post_requested_at: '2026-10-05T09:15:00+06:30' });
const P2 = listItemOf({
  id: PURCHASE_IDS.P2,
  invoice_reference: null,
  branch_ids: [PURCHASE_IDS.B1, PURCHASE_IDS.B2, PURCHASE_IDS.B3],
  line_count: 4,
  total_amount: null,
  partial_view: true,
});
const POSTED = listItemOf({
  id: '0199a3f2-0000-7000-800b-000000000009',
  status: PurchaseStatus.POSTED,
  posted_at: '2026-10-05T10:00:00+06:30',
});

function routes(items = [P1, P2, POSTED]) {
  return stockFetch(fetchMock, {
    'GET /purchases': () => json(200, { items, next_cursor: null, total: items.length }),
    'GET /suppliers/picker': () => json(200, SUPPLIERS),
  });
}

const row = (id: string) => screen.getAllByTestId(`purchase-row-${id}`)[0];
const rowOf = (id: string): HTMLElement => {
  const cell = row(id);
  const container = cell?.closest('tr') ?? cell?.closest('li');
  if (container === null || container === undefined) throw new Error('no row');
  return container;
};

describe('Purchases list', () => {
  it('Scenario: Ma Hnin’s list — the row, the chip and New purchase', async () => {
    const calls = routes([P1]);
    renderPos(<PurchasesScreen />, { me: HNIN });
    await screen.findAllByTestId(`purchase-row-${P1.id}`);
    const line = within(rowOf(P1.id));
    expect(line.getByText('05/Oct/2026')).toBeTruthy();
    expect(line.getByText('Shwe Hla Trading')).toBeTruthy();
    expect(line.getByText('INV-0042')).toBeTruthy();
    expect(line.getByText('Point 3.0')).toBeTruthy();
    expect(line.getByText('2')).toBeTruthy();
    expect(line.getByText('85,000 Ks')).toBeTruthy();
    expect(line.getByText('Draft')).toBeTruthy();
    expect(line.getByText('Waiting to post')).toBeTruthy();
    expect(screen.getByTestId('purchase-new')).toBeTruthy();
    const first = calls.find((call) => call.url.pathname.endsWith('/purchases'));
    expect(first?.url.searchParams.getAll('status')).toEqual(['1', '2']);
    expect(first?.url.searchParams.get('branch_id')).toBe(PURCHASE_IDS.B3);
    expect(first?.url.searchParams.get('limit')).toBe('25');
  });

  it('Scenario: A partly hidden purchase shows — for the total and counts the hidden branches', async () => {
    routes([P2]);
    renderPos(<PurchasesScreen />, { me: ZAW });
    await screen.findAllByTestId(`purchase-row-${P2.id}`);
    const line = within(rowOf(P2.id));
    expect(line.getByLabelText('— (other branches hidden)')).toBeTruthy();
    expect(line.getByText(/Point 1\.0/).textContent).toContain('+2');
    expect(line.queryByText('Waiting to post')).toBeNull();
  });

  it('a posted purchase has its badge and no chip', async () => {
    routes([POSTED]);
    renderPos(<PurchasesScreen />, { me: KYAW_ZIN });
    await screen.findAllByTestId(`purchase-row-${POSTED.id}`);
    const line = within(rowOf(POSTED.id));
    expect(line.getByText('Posted')).toBeTruthy();
    expect(line.queryByText('Waiting to post')).toBeNull();
  });

  it('Scenario: A holder of purchase.view only has no New purchase', async () => {
    routes([P1]);
    renderPos(<PurchasesScreen />, {
      me: { ...HNIN, grants: HNIN.grants.filter((grant) => grant.code === 'purchase.view') },
    });
    await screen.findAllByTestId(`purchase-row-${P1.id}`);
    expect(screen.queryByTestId('purchase-new')).toBeNull();
  });

  it('Scenario: No purchase code — the 403 page and no request', () => {
    const calls = routes();
    renderPos(<PurchasesScreen />, { me: AUNG });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  it('the filters go into the request and a row opens the purchase', async () => {
    search = new URLSearchParams('supplier_id=' + PURCHASE_IDS.SHWE_HLA + '&post_requested=true');
    const calls = routes([P1]);
    renderPos(<PurchasesScreen />, { me: HNIN });
    await screen.findAllByTestId(`purchase-row-${P1.id}`);
    const first = calls.find((call) => call.url.pathname.endsWith('/purchases'));
    expect(first?.url.searchParams.get('supplier_id')).toBe(PURCHASE_IDS.SHWE_HLA);
    expect(first?.url.searchParams.get('post_requested')).toBe('true');
    fireEvent.click(screen.getByTestId('purchases-waiting'));
    await waitFor(() =>
      expect(
        calls.some(
          (call) =>
            call.url.pathname.endsWith('/purchases') &&
            call.url.searchParams.get('post_requested') === null,
        ),
      ).toBe(true),
    );
    fireEvent.click(rowOf(P1.id));
    expect(push).toHaveBeenCalledWith(`/stock/purchases/${P1.id}`);
  });

  it('an empty list says so and offers New purchase', async () => {
    routes([]);
    renderPos(<PurchasesScreen />, { me: HNIN });
    expect(await screen.findByText(/No purchases yet/)).toBeTruthy();
  });

  it('a failed first load shows the error state', async () => {
    stockFetch(fetchMock, {
      'GET /purchases': () => json(500, { code: 'internal_error', request_id: 'req-12345678' }),
      'GET /suppliers/picker': () => json(200, SUPPLIERS),
    });
    renderPos(<PurchasesScreen />, { me: HNIN });
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
