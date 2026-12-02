// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { StockTransferStatus } from '@point/shared';

import { renderPos } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { AUNG, stockFetch } from '../../../../../test/stock-fixtures';
import {
  BRANCHES,
  HNIN_TRANSFERS,
  TRANSFER_IDS,
  ZAW,
  listItemOf,
} from '../../../../../test/transfer-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-stock-transfers task 6.2 — spec "The transfers screens" (AD-STK-04 · AD-CMP-05 · AD-LIST-01 / 05 · AD-PERM-02 ·
// design D11): route, receiver, lines and quantities with the status badge and "Short N" / "Over N", the filters
// in the request and the address, New transfer behind its grant, the states, and the refused page.
let search = new URLSearchParams();
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/transfers',
  useSearchParams: () => search,
}));
vi.mock('../../../../../lib/session/branch', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../../../lib/session/branch')>();
  return {
    ...original,
    useBranch: () => ({ branchId: TRANSFER_IDS.B3, setBranchId: vi.fn(), startBranch: null }),
  };
});
const { TransfersScreen } = await import('./transfers-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search = new URLSearchParams();
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
  window.history.replaceState(null, '', '/stock/transfers');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const T1 = listItemOf();
const T2 = listItemOf({
  id: TRANSFER_IDS.T2,
  status: StockTransferStatus.RECEIVED,
  from_branch_id: TRANSFER_IDS.B3,
  to_branch_id: TRANSFER_IDS.B1,
  receiver_type: 2,
  receiver_employee: null,
  quantity_sent: 2,
  quantity_received: 3,
  flags: ['over'],
  received_at: '2026-10-05T16:00:00.000+06:30',
});
const SHORT = listItemOf({
  id: '0199a3f2-0000-7000-8015-000000000003',
  status: StockTransferStatus.RECEIVED,
  quantity_received: 4,
  flags: ['short'],
});
const DRAFT = listItemOf({
  id: '0199a3f2-0000-7000-8015-000000000004',
  status: StockTransferStatus.DRAFT,
  receiver_employee: null,
  receiver_type: 2,
  flags: [],
  sent_at: null,
});

function routes(items = [T1, T2, SHORT, DRAFT]) {
  return stockFetch(fetchMock, {
    'GET /stock-transfers': () => json(200, { items, next_cursor: null, total: items.length }),
    'GET /branches': () => json(200, BRANCHES),
  });
}

describe('Transfers', () => {
  it('Scenario: The rows show route, receiver, lines, quantities and the status with its flag', async () => {
    routes();
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    const row = (await screen.findAllByText('Point 1.0 → Point 3.0'))[0] as HTMLElement;
    const line = row.closest('tr') as HTMLElement;
    expect(within(line).getByText('Ko Aung')).toBeTruthy();
    expect(within(line).getByText('In transit')).toBeTruthy();
    // The second row: to all B1 staff, received 3 of 2 — "Over 1".
    const back = screen.getByText('Point 3.0 → Point 1.0').closest('tr') as HTMLElement;
    expect(within(back).getByText('All branch staff')).toBeTruthy();
    expect(within(back).getByText('Received')).toBeTruthy();
    expect(within(back).getByText('Over 1')).toBeTruthy();
    // A short receipt, and a draft without a flag.
    expect(screen.getByTestId(`transfer-status-${SHORT.id}`).textContent).toContain('Short 1');
    expect(screen.getByTestId(`transfer-status-${DRAFT.id}`).textContent).toBe('Draft');
  });

  it('Scenario: A row opens its transfer page', async () => {
    routes();
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    const row = (await screen.findAllByText('Point 1.0 → Point 3.0'))[0] as HTMLElement;
    fireEvent.click(row);
    expect(push).toHaveBeenCalledWith(`/stock/transfers/${T1.id}`);
  });

  it('Scenario: The default request asks for the branch of the chip, any direction, 25 rows', async () => {
    const calls = routes();
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    await screen.findAllByText('Point 1.0 → Point 3.0');
    const url = calls.find((call) => call.url.pathname.endsWith('/stock-transfers'))?.url;
    expect(url?.searchParams.get('branch_id')).toBe(TRANSFER_IDS.B3);
    expect(url?.searchParams.get('limit')).toBe('25');
    expect(url?.searchParams.has('direction')).toBe(false);
    expect(url?.searchParams.has('status')).toBe(false);
  });

  it('Scenario: Direction, flag and status filters go to the request and the address', async () => {
    const calls = routes();
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    await screen.findAllByText('Point 1.0 → Point 3.0');
    fireEvent.click(screen.getByTestId('transfers-direction-in'));
    fireEvent.click(screen.getByTestId('transfers-flag-in_transit'));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelled' }));
    await waitFor(() => {
      const last = calls.at(-1)?.url;
      expect(last?.searchParams.get('direction')).toBe('in');
      expect(last?.searchParams.get('flag')).toBe('in_transit');
      expect(last?.searchParams.getAll('status')).toStrictEqual(['0']);
    });
    expect(window.location.search).toContain('direction=in');
    expect(window.location.search).toContain('flag=in_transit');
    expect(window.location.search).toContain('status=0');
  });

  it('Scenario: The filters of the address come back', async () => {
    search = new URLSearchParams('direction=out&flag=short&status=3');
    const calls = routes();
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    await screen.findAllByText('Point 1.0 → Point 3.0');
    const url = calls.find((call) => call.url.pathname.endsWith('/stock-transfers'))?.url;
    expect(url?.searchParams.get('direction')).toBe('out');
    expect(url?.searchParams.get('flag')).toBe('short');
    expect(url?.searchParams.getAll('status')).toStrictEqual(['3']);
    expect(screen.getByTestId('transfers-direction-out').getAttribute('aria-pressed')).toBe('true');
  });

  it('Scenario: New transfer is there for a holder of transfer.create and opens the form', async () => {
    routes();
    renderPos(<TransfersScreen />, { me: ZAW });
    await screen.findAllByText('Point 1.0 → Point 3.0');
    fireEvent.click(screen.getByTestId('transfer-new'));
    expect(push).toHaveBeenCalledWith('/stock/transfers/new');
  });

  it('Scenario: A reader without transfer.create has no New transfer', async () => {
    const view = {
      ...HNIN_TRANSFERS,
      grants: HNIN_TRANSFERS.grants.filter((g) => g.code === 'transfer.view'),
    };
    routes();
    renderPos(<TransfersScreen />, { me: view });
    await screen.findAllByText('Point 1.0 → Point 3.0');
    expect(screen.queryByTestId('transfer-new')).toBeNull();
  });

  it('Scenario: Nothing yet — the empty state; with a filter it says so', async () => {
    routes([]);
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    expect(await screen.findByText('No transfers yet.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('transfers-flag-short'));
    expect(await screen.findByText('No transfer matches these filters.')).toBeTruthy();
  });

  it('Scenario: A phone shows cards with the quantities', async () => {
    mockViewport(360);
    routes();
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    const card = await screen.findByTestId(`transfer-row-${T1.id}`);
    expect(card.textContent).toBe('Point 1.0 → Point 3.0');
    expect(screen.getAllByText('Ko Aung · 1 line').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sent 5 · Received –').length).toBeGreaterThan(0);
  });

  it('Scenario: The list cannot be loaded — the error state with Retry', async () => {
    fetchMock.mockImplementation(async (input) =>
      String(input).includes('/branches')
        ? json(200, BRANCHES)
        : json(500, { code: 'internal_error', request_id: '0199a3f2-aaaa' }),
    );
    renderPos(<TransfersScreen />, { me: HNIN_TRANSFERS });
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  it('Scenario: A barber with no transfer code gets the forbidden page and no request', () => {
    const calls = routes();
    renderPos(<TransfersScreen />, { me: AUNG });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(calls).toHaveLength(0);
  });
});
