// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HttpStatus, type Notification } from '@point/shared';

import { AUNG_ROWS, fiftySixRows, pageOf, rowId } from '../../test/notification-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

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
          ? json(500, problem(500, 'internal_error'))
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
      // Opening an item marks it read (task 8.2); the answer is not what this test looks at.
      ...Object.fromEntries(
        AUNG_ROWS.map((row) => [`POST /api/v1/notifications/${row.id}/read`, json(200, row)]),
      ),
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

  // add-notifications-inbox tasks 8.2 / 8.4 — the writes: opening an item marks it read and follows its link,
  // **Mark all read** sends no body, delete removes the item at once, and a failed write puts the badge back.
  describe('the writes', () => {
    let stored: Notification[];
    let failRead = false;
    const served = (): Record<string, Parameters<typeof routeFetch>[1][string]> => {
      const unread = () => stored.filter((row) => row.read_at === null).length;
      const routes: Record<string, Parameters<typeof routeFetch>[1][string]> = {
        [LIST]: () => json(200, pageOf(stored, { unread: unread() })),
        [COUNT]: () => json(200, { count: unread() }),
        'POST /api/v1/notifications/read-all': () => {
          stored = stored.map((row) => ({ ...row, read_at: '2026-10-05T10:42:00.000+06:30' }));
          return json(200, { updated_count: 3, unread_count: 0 });
        },
      };
      for (const row of AUNG_ROWS) {
        routes[`POST /api/v1/notifications/${row.id}/read`] = () => {
          if (failRead) return json(500, problem(500, 'internal_error'));
          stored = stored.map((found) =>
            found.id === row.id ? { ...found, read_at: '2026-10-05T10:42:00.000+06:30' } : found,
          );
          return json(
            200,
            stored.find((found) => found.id === row.id),
          );
        };
        routes[`DELETE /api/v1/notifications/${row.id}`] = () => {
          stored = stored.filter((found) => found.id !== row.id);
          return new Response(null, { status: HttpStatus.NO_CONTENT });
        };
      }
      return routes;
    };
    const sentWith = (method: string, path: string) =>
      fetchMock.mock.calls.find(([url, init]) => String(url) === path && init?.method === method);
    beforeEach(() => {
      stored = [...AUNG_ROWS];
      failRead = false;
    });

    it('Scenario: A stock notice — the click marks it read, the badge falls to 2 and the link is followed', async () => {
      routeFetch(fetchMock, served());
      renderPos(<NotificationBellContainer />);
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('3'));
      await open();
      fireEvent.click(await screen.findByText(/Low stock: 2 left/));
      expect(push).toHaveBeenCalledWith('/stock');
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('2'));
      await waitFor(() =>
        expect(sentWith('POST', `/api/v1/notifications/${rowId(1)}/read`)).toBeDefined(),
      );
    });

    it('Scenario: An item with no link — it is marked read, the badge falls and the page does not change', async () => {
      routeFetch(fetchMock, served());
      renderPos(<NotificationBellContainer />);
      await open();
      fireEvent.click(await screen.findByText(/New sign-in on Windows/));
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('2'));
      expect(push).not.toHaveBeenCalled();
    });

    it('a read item sends nothing when it is opened', async () => {
      stored = AUNG_ROWS.map((row) => ({ ...row, read_at: '2026-10-05T10:40:00.000+06:30' }));
      routeFetch(fetchMock, served());
      renderPos(<NotificationBellContainer />);
      await open();
      fireEvent.click(await screen.findByText(/Low stock: 2 left/));
      expect(push).toHaveBeenCalledWith('/stock');
      expect(sentWith('POST', `/api/v1/notifications/${rowId(1)}/read`)).toBeUndefined();
    });

    it('Scenario: The mark fails — the badge returns to 3 and the link is still followed', async () => {
      failRead = true;
      routeFetch(fetchMock, served());
      renderPos(<NotificationBellContainer />);
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('3'));
      await open();
      fireEvent.click(await screen.findByText(/Low stock: 2 left/));
      expect(push).toHaveBeenCalledWith('/stock');
      await waitFor(() =>
        expect(sentWith('POST', `/api/v1/notifications/${rowId(1)}/read`)).toBeDefined(),
      );
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('3'));
    });

    it('Scenario: Mark all — sent with no body, the three items read and no badge', async () => {
      routeFetch(fetchMock, served());
      renderPos(<NotificationBellContainer />);
      await open();
      fireEvent.click(await screen.findByTestId('bell-mark-all'));
      await waitFor(() => expect(screen.queryByTestId('bell-badge')).toBeNull());
      const call = sentWith('POST', '/api/v1/notifications/read-all');
      expect(call?.[1]?.body).toBeUndefined();
      for (const row of AUNG_ROWS) {
        expect(screen.getByTestId(`bell-item-${row.id}`).getAttribute('data-read')).toBe('true');
      }
    });

    it('Scenario: Delete one — the 04/Oct item goes with its group Earlier, and the badge shows 2', async () => {
      routeFetch(fetchMock, served());
      renderPos(<NotificationBellContainer />);
      await open();
      fireEvent.click(await screen.findByTestId(`bell-delete-${rowId(3)}`));
      await waitFor(() => expect(screen.queryByTestId(`bell-item-${rowId(3)}`)).toBeNull());
      expect(screen.queryByRole('region', { name: 'Earlier' })).toBeNull();
      await waitFor(() => expect(screen.getByTestId('bell-badge').textContent).toBe('2'));
      expect(sentWith('DELETE', `/api/v1/notifications/${rowId(3)}`)).toBeDefined();
    });

    it('a failed delete brings the item back', async () => {
      const routes = served();
      routes[`DELETE /api/v1/notifications/${rowId(3)}`] = json(
        500,
        problem(500, 'internal_error'),
      );
      routeFetch(fetchMock, routes);
      renderPos(<NotificationBellContainer />);
      await open();
      fireEvent.click(await screen.findByTestId(`bell-delete-${rowId(3)}`));
      await waitFor(() => expect(screen.getByTestId(`bell-item-${rowId(3)}`)).toBeTruthy());
      expect(screen.getByTestId('bell-badge').textContent).toBe('3');
    });
  });
});
