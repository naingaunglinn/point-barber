// @vitest-environment jsdom
import { QueryClient } from '@tanstack/react-query';
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AUNG_ROWS, notificationOf, pageOf, rowId } from '../../test/notification-fixtures';
import { routeFetch } from '../../test/pos-render';
import { json, renderStaff } from '../../test/render';
import { FakeRealtimeClient } from '../realtime/client';
import { RealtimeProvider } from '../realtime/provider';
import { useNotificationEvents } from './events';
import { notificationKeys } from './queries';

// add-notifications-inbox task 8.5 — the live side of the bell (spec "A toast shows only for a live
// notification of a type that asks for it" · "Without the socket the bell refetches; with it the events refresh
// the bell" · AD-NTF-03 · AD-TOAST-01 · design D11 · D12), through the realtime hub of add-realtime-gateway with
// a fake client: `created` with `toast` true shows one toast with the text of the fetched row, `toast` false only
// refreshes the bell, `updated` and `read_all` invalidate the keys, and a row found by a refetch has no event,
// so it is never toasted.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), refresh: vi.fn() }),
}));
const success = vi.hoisted(() => vi.fn<(text: string) => void>());
vi.mock('@point/ui', async (original) => ({
  ...(await original<typeof import('@point/ui')>()),
  toast: { success, warning: vi.fn() },
}));

const FIRST_PAGE = 'GET /api/v1/notifications?limit=25';
const USER_ROOM = 'user:0199a3f2-0000-7000-8002-00000000e004';
void USER_ROOM;
const created = (id: string, toast: boolean) => ({
  event: 'notification.created',
  at: '2026-10-05T09:30:00+06:30',
  branch_id: null,
  entity_type: null,
  entity_id: null,
  actor_user_id: null,
  data: { notification_id: id, type_code: 'stock.low', category: 4, unread_count: 3, toast },
});

function Bell() {
  useNotificationEvents('en');
  return null;
}
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  success.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const fake = new FakeRealtimeClient();
  const client = new QueryClient();
  const invalidated: unknown[][] = [];
  vi.spyOn(client, 'invalidateQueries').mockImplementation((filters) => {
    invalidated.push([...(filters?.queryKey ?? [])]);
    return Promise.resolve();
  });
  renderStaff(
    <RealtimeProvider createClient={() => fake}>
      <Bell />
    </RealtimeProvider>,
    { client },
  );
  return { fake, invalidated };
}
const REFRESH = [[...notificationKeys.list], [...notificationKeys.unreadCount]];

describe('add-notifications-inbox · notification events', () => {
  it('Scenario: A booking for the booked barber — toast true: both keys refresh and one toast shows the row text', async () => {
    routeFetch(fetchMock, { [FIRST_PAGE]: json(200, pageOf(AUNG_ROWS, { unread: 3 })) });
    const { fake, invalidated } = setup();
    act(() => fake.emit('notification.created', created(rowId(1), true)));
    expect(invalidated).toStrictEqual(REFRESH);
    await waitFor(() => expect(success).toHaveBeenCalledTimes(1));
    expect(success.mock.calls[0]?.[0]).toBe(
      'Low stock: 2 left, at or below the threshold of 5. Open to see the product.',
    );
  });

  it('Scenario: A quiet type — toast false only refreshes the bell', async () => {
    routeFetch(fetchMock, { [FIRST_PAGE]: json(200, pageOf(AUNG_ROWS, { unread: 3 })) });
    const { fake, invalidated } = setup();
    act(() => fake.emit('notification.created', created(rowId(1), false)));
    expect(invalidated).toStrictEqual(REFRESH);
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(success).not.toHaveBeenCalled();
  });

  it('a toast for a row the first page does not hold shows nothing', async () => {
    routeFetch(fetchMock, { [FIRST_PAGE]: json(200, pageOf([notificationOf(9)], { unread: 1 })) });
    const { fake } = setup();
    act(() => fake.emit('notification.created', created(rowId(1), true)));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await Promise.resolve();
    expect(success).not.toHaveBeenCalled();
  });

  it('a failed fetch of the row shows no toast and throws nothing', async () => {
    routeFetch(fetchMock, {
      [FIRST_PAGE]: json(500, {
        type: 'about:blank',
        title: '',
        status: 500,
        code: 'internal_error',
        request_id: '',
      }),
    });
    const { fake } = setup();
    act(() => fake.emit('notification.created', created(rowId(1), true)));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await Promise.resolve();
    expect(success).not.toHaveBeenCalled();
  });

  it('Scenario: Another device marks all read — updated and read_all refresh the keys', () => {
    const { fake, invalidated } = setup();
    act(() =>
      fake.emit('notification.updated', {
        ...created(rowId(1), false),
        event: 'notification.updated',
        data: { notification_id: rowId(1), action: 'read', unread_count: 2 },
      }),
    );
    act(() =>
      fake.emit('notification.read_all', {
        ...created(rowId(1), false),
        event: 'notification.read_all',
        data: { unread_count: 0 },
      }),
    );
    expect(invalidated).toStrictEqual([...REFRESH, ...REFRESH]);
  });

  it('without a realtime provider the hook does nothing', () => {
    renderStaff(<Bell />);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
