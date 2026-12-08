// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUNG_ROWS, fiftySixRows, pageOf, rowId } from '../../test/notification-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-notifications-inbox task 8.4 — the bell of the staff shell (spec "The bell shows the unread count and
// the recent notifications of the signed-in user" · "Opening a notification…" · AD-NTF-01 · NT-5 · design
// D12): the badge at 99 / 100 / 0, Today and Earlier, **Show older** over a cursor, empty, the error with
// Retry and the badge kept, opening an item. Read, read all and delete are not offered (group 6 endpoints).
const push = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { NotificationBellContainer } = await import('./NotificationBellContainer');

const LIST = 'GET /api/v1/notifications?limit=25';
const COUNT = 'GET /api/v1/notifications/unread-count';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const open = async () => {
  fireEvent.click(await screen.findByTestId('bell'));
};

describe('add-notifications-inbox · the bell', () => {
  it.each([
    [99, '99'],
    [100, '99+'],
    [0, ''],
  ])('Scenario: Badge at 99, 100 and 0 — %i reads "%s"', async (count, text) => {
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf([], { unread: count })),
      [COUNT]: json(200, { count }),
    });
    renderPos(<NotificationBellContainer />);
    if (text === '') {
      await waitFor(() =>
        expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
          '/api/v1/notifications/unread-count',
        ),
      );
      await Promise.resolve();
      expect(screen.queryByTestId('bell-badge')).toBeNull();
    } else {
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe(text));
    }
  });

  it('Scenario: Today and Earlier — the 10:37 and 09:30 rows and the 04/Oct row, in the text of the key', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf(AUNG_ROWS, { unread: 3 })),
      [COUNT]: json(200, { count: 3 }),
    });
    renderPos(<NotificationBellContainer />);
    await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('3'));
    await open();
    const today = await screen.findByRole('region', { name: 'Today' });
    const earlier = screen.getByRole('region', { name: 'Earlier' });
    expect(within(today).getAllByRole('listitem')).toHaveLength(2);
    expect(within(earlier).getAllByRole('listitem')).toHaveLength(1);
    expect(
      within(earlier).getByText('New sign-in on Windows · Chrome on 04/Oct/2026 at 5:30 PM.'),
    ).toBeTruthy();
    expect(within(today).getByText(/Low stock: 2 left/)).toBeTruthy();
  });

  it('Scenario: More than a page — 25 rows and Show older; after two taps 56 rows and no button', async () => {
    const rows = fiftySixRows();
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf(rows.slice(0, 25), { next: 'c1', unread: 56 })),
      'GET /api/v1/notifications?limit=25&cursor=c1': json(
        200,
        pageOf(rows.slice(25, 50), { next: 'c2', unread: 56 }),
      ),
      'GET /api/v1/notifications?limit=25&cursor=c2': json(
        200,
        pageOf(rows.slice(50), { unread: 56 }),
      ),
      [COUNT]: json(200, { count: 56 }),
    });
    renderPos(<NotificationBellContainer />);
    await open();
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(25));
    fireEvent.click(screen.getByTestId('bell-show-older'));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(50));
    fireEvent.click(screen.getByTestId('bell-show-older'));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(56));
    expect(screen.queryByTestId('bell-show-older')).toBeNull();
  });

  it('Scenario: Empty — Ko Zaw sees "No notifications"', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf([], { unread: 0 })),
      [COUNT]: json(200, { count: 0 }),
    });
    renderPos(<NotificationBellContainer />);
    await open();
    expect(await screen.findByText('No notifications')).toBeTruthy();
  });

  it('Scenario: Error — the load error with Retry and the badge still shows 3', async () => {
    let failing = true;
    routeFetch(fetchMock, {
      [LIST]: () =>
        failing
          ? json(500, {
              type: 'about:blank',
              title: '',
              status: 500,
              code: 'internal_error',
              request_id: '',
            })
          : json(200, pageOf(AUNG_ROWS, { unread: 3 })),
      [COUNT]: json(200, { count: 3 }),
    });
    renderPos(<NotificationBellContainer />);
    await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('3'));
    await open();
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Notifications could not be loaded.',
    );
    expect(screen.getByTestId('bell-badge').textContent).toBe('3');
    failing = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId(`bell-item-${rowId(1)}`)).toBeTruthy();
  });

  it('opening an item with a link goes to it; an item with no link stays', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf(AUNG_ROWS, { unread: 3 })),
      [COUNT]: json(200, { count: 3 }),
    });
    renderPos(<NotificationBellContainer />);
    await open();
    fireEvent.click(await screen.findByText(/Low stock: 2 left/));
    expect(push).toHaveBeenCalledWith('/stock');
    push.mockReset();
    await open();
    fireEvent.click(await screen.findByText(/New sign-in on Windows/));
    expect(push).not.toHaveBeenCalled();
  });

  it('offers no Mark all read and no delete while their endpoints are missing', async () => {
    routeFetch(fetchMock, {
      [LIST]: json(200, pageOf(AUNG_ROWS, { unread: 3 })),
      [COUNT]: json(200, { count: 3 }),
    });
    renderPos(<NotificationBellContainer />);
    await open();
    await screen.findByTestId(`bell-item-${rowId(1)}`);
    expect(screen.queryByTestId('bell-mark-all')).toBeNull();
    expect(screen.queryByTestId(`bell-delete-${rowId(1)}`)).toBeNull();
  });
});
