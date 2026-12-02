// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { stockFetch } from '../../test/stock-fixtures';
import { AUNG_NO_CODE, BRANCHES, TRANSFER_IDS, listItemOf } from '../../test/transfer-fixtures';

// add-stock-transfers task 6.6 — spec "Today shows the transfers to receive" (P6.TRF.02 · AD-TODAY-02 · AD-STATE-02 ·
// TR1 ★): one "Transfer to receive" card for each SENT transfer, with the sending branch, the lines and the send
// time; a tap opens the transfer; with none, no card; a failed query shows the error state with Retry.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { TodayTransfers } = await import('./TodayTransfers');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(items: ReturnType<typeof listItemOf>[], locale: 'en' | 'my' = 'en') {
  const calls = stockFetch(fetchMock, {
    'GET /branches': () => json(200, BRANCHES),
    'GET /me/stock-transfers': () => json(200, { items }),
  });
  renderPos(<TodayTransfers />, { me: AUNG_NO_CODE, locale });
  return calls;
}

describe('Today — Transfer to receive', () => {
  it('Scenario: Ko Aung sees the card and a tap opens the transfer', async () => {
    const calls = open([listItemOf()]);
    expect(await screen.findByText('Transfer to receive')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByText('From Point 1.0 · 1 line · 10:00 AM')).toBeTruthy(),
    );
    fireEvent.click(screen.getByTestId(`today-transfer-${TRANSFER_IDS.T1}`));
    expect(push).toHaveBeenCalledWith(`/stock/transfers/${TRANSFER_IDS.T1}`);
    const request = calls.find((call) => call.url.pathname.endsWith('/me/stock-transfers'));
    expect(request?.url.searchParams.getAll('status')).toStrictEqual(['2']);
  });

  it('Scenario: Two transfers are two cards; the count says lines', async () => {
    open([listItemOf(), listItemOf({ id: TRANSFER_IDS.T2, line_count: 3 })]);
    await waitFor(() => expect(screen.getAllByText('Transfer to receive')).toHaveLength(2));
    await waitFor(() =>
      expect(screen.getByText('From Point 1.0 · 3 lines · 10:00 AM')).toBeTruthy(),
    );
  });

  it('Scenario: Nothing to receive — no card and no empty state', async () => {
    const calls = open([]);
    await waitFor(() =>
      expect(calls.some((call) => call.url.pathname.endsWith('/me/stock-transfers'))).toBe(true),
    );
    await waitFor(() => expect(screen.queryByTestId('today-transfers')).toBeNull());
    expect(screen.queryByText('Transfer to receive')).toBeNull();
  });

  it('Scenario: In Myanmar the card reads in Myanmar', async () => {
    open([listItemOf()], 'my');
    expect(await screen.findByText('လက်ခံရမယ့် ပစ္စည်း')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByText('ပွိုင့် ၁.၀ က · 1 မျိုး · 10:00 AM')).toBeTruthy(),
    );
  });

  it('Scenario: The query fails — the error state, and Retry loads again', async () => {
    let calls = 0;
    stockFetch(fetchMock, {
      'GET /branches': () => json(200, BRANCHES),
      'GET /me/stock-transfers': () => {
        calls += 1;
        return calls === 1
          ? json(500, problem(500, 'internal_error'))
          : json(200, { items: [listItemOf()] });
      },
    });
    renderPos(<TodayTransfers />, { me: AUNG_NO_CODE });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Transfer to receive')).toBeTruthy();
  });
});
