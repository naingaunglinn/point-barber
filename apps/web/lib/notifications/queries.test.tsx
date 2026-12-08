// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUNG_ROWS, pageOf } from '../../test/notification-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { NOTIFICATION_REFETCH_MS, useNotificationList, useUnreadCount } from './queries';

// add-notifications-inbox task 8.2 — the queries of the bell (spec "Without the socket the bell refetches; with
// it the events refresh the bell" · API-RT-02 · AD-PERF-03 · CG-UI-03 / 07 · design D12): the list and the count
// load on mount, on window focus, on reconnect and every 5 minutes (300,000 ms). The writes come with the API
// of group 6.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));

const LIST = 'GET /api/v1/notifications?limit=25';
const COUNT = 'GET /api/v1/notifications/unread-count';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function Probe() {
  const list = useNotificationList();
  const count = useUnreadCount();
  const first = list.data?.pages[0];
  const text = `${first?.items.length ?? '-'}|${count.data ?? '-'}`;
  return <output data-testid="probe">{text}</output>;
}
const calls = (what: string) =>
  fetchMock.mock.calls.filter(([url]) => `GET ${String(url)}` === what).length;

describe('add-notifications-inbox · bell queries', () => {
  it('the refetch fallback is 5 minutes', () => {
    expect(NOTIFICATION_REFETCH_MS).toBe(300_000);
  });

  it('loads on mount, then on focus, on reconnect and every 5 minutes', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf(AUNG_ROWS, { unread: 3 })),
      [COUNT]: json(200, { count: 3 }),
    });
    renderPos(<Probe />);
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('3|3'));
    expect([calls(LIST), calls(COUNT)]).toStrictEqual([1, 1]);

    // The window regains focus.
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect([calls(LIST), calls(COUNT)]).toStrictEqual([2, 2]));

    // The network goes and comes back.
    act(() => {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect([calls(LIST), calls(COUNT)]).toStrictEqual([3, 3]));

    // 5 minutes after the last fetch, with no action.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(NOTIFICATION_REFETCH_MS);
    });
    await waitFor(() => expect([calls(LIST), calls(COUNT)]).toStrictEqual([4, 4]));
  });

  it('Scenario: A booking arrives while the socket is absent — the count rises at the next refetch', async () => {
    let count = 1;
    routeFetch(fetchMock, {
      [LIST]: () => json(200, pageOf(AUNG_ROWS.slice(2), { unread: count })),
      [COUNT]: () => json(200, { count }),
    });
    renderPos(<Probe />);
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('1|1'));
    count = 2;
    // Still 1 until a refetch.
    expect(screen.getByTestId('probe').textContent).toBe('1|1');
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(screen.getByTestId('probe').textContent).toBe('1|2'));
  });
});
