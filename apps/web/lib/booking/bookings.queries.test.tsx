// @vitest-environment jsdom
import {
  BookingStatus,
  type BookingListItem,
  type BookingListPage,
  HttpStatus,
  ScopeType,
} from '@point/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IDS, meOf } from '../../test/pos-fixtures';
import { routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { GrantsProvider } from '../session/grants';
import { bookingKeys } from './bookings.keys';
import { bookingListSearch, fetchBookingsPage, useBookings } from './bookings.queries';

// add-booking-list tasks 4.1 and 4.2 — the query string, the page fetch and the hook `useBookings` (P3.BKG.01 ·
// AD-LIST-05 · owner EM8 = D · design D6): two pages of Ko Aung's BOOKED bookings, no request while turned off, for
// a user without a booking code or with a limit outside 1 – 100, and a new filter starting from the first page.
const AUNG: string = IDS.AUNG;
const MIN = '0199a3f2-0000-7000-8003-00000000e005';
const PHYO = '0199a3f2-0000-7000-800b-000000000002';

const item = (n: number, customer: string): BookingListItem => ({
  id: `0199b2a4-6c00-7000-8000-00000000000${n}`,
  branch_id: IDS.B3,
  business_date: '2026-10-08',
  starts_at: `2026-10-08T1${n}:00:00+06:30`,
  ends_at: `2026-10-08T1${n}:30:00+06:30`,
  customer_id: PHYO,
  customer_name: customer,
  services_label_mm: 'ဆံပင်ညှပ်',
  services_label_en: 'Haircut',
  booked_employee: { id: AUNG, display_name: 'Ko Aung' },
  channel: 2,
  location_type: 1,
  status: BookingStatus.BOOKED,
  total_amount: 8_000,
});
const FIRST: BookingListPage = {
  items: [item(0, 'Ma Su'), item(1, 'Ko Phyo')],
  next_cursor: 'C1',
  total: 4,
};
const SECOND: BookingListPage = {
  items: [item(2, 'Ma Su'), item(3, 'Ko Phyo')],
  next_cursor: null,
  total: 4,
};
const DIALOG = { employee_id: AUNG, status: [1] as [1], from: '2026-10-05' };
const DIALOG_URL = `/api/v1/bookings?employee_id=${AUNG}&status=1&from=2026-10-05&limit=2`;

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  manager = wrapperOf(['booking.view']);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const urls = () => fetchMock.mock.calls.map(([url]) => String(url));

function wrapperOf(codes: readonly string[]) {
  const me = meOf({
    grants: codes.map((code) => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] })),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { readonly children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <GrantsProvider me={me}>{children}</GrantsProvider>
    </QueryClientProvider>
  );
}
// A fresh query cache for every test: a cached answer of an earlier test would answer the same address.
let manager = wrapperOf(['booking.view']);

describe('bookingListSearch (task 4.1)', () => {
  it('writes the members in the fixed order, repeats the code lists and leaves empty members out', () => {
    expect(
      bookingListSearch(
        {
          q: 'su',
          sort: '-starts_at',
          to: '2026-10-19',
          from: '2026-10-05',
          location_type: [2],
          channel: [1, 2],
          status: [0, 1],
          customer_id: 'c',
          employee_id: 'e',
          branch_id: 'b',
        },
        'CUR',
        25,
      ),
    ).toBe(
      'branch_id=b&employee_id=e&customer_id=c&status=0&status=1&channel=1&channel=2&location_type=2' +
        '&from=2026-10-05&to=2026-10-19&q=su&sort=-starts_at&limit=25&cursor=CUR',
    );
  });

  it('leaves out an undefined or empty member, an empty list and the cursor of the first page', () => {
    expect(bookingListSearch({ q: '', branch_id: undefined, status: [], from: '' }, null, 25)).toBe(
      'limit=25',
    );
  });

  it('the same filter in another key order is the same address', () => {
    expect(bookingListSearch({ from: 'a', to: 'b' }, null, 2)).toBe(
      bookingListSearch({ to: 'b', from: 'a' }, null, 2),
    );
  });

  it('keys: `all` covers every list, a list is keyed by its filter and limit', () => {
    expect(bookingKeys.all).toStrictEqual(['bookings']);
    expect(bookingKeys.list({ q: 'su' }, 25)).toStrictEqual(['bookings', 'list', { q: 'su' }, 25]);
  });

  it('fetchBookingsPage reads one page and sends the cursor', async () => {
    routeFetch(fetchMock, { [`GET /api/v1/bookings?q=su&limit=10&cursor=C1`]: json(200, SECOND) });
    await expect(
      fetchBookingsPage({ q: 'su' }, { cursor: 'C1', limit: 10 }),
    ).resolves.toStrictEqual(SECOND);
  });
});

describe('useBookings (task 4.2)', () => {
  it('Scenario: Two pages of Ko Aung’s bookings — 2 items, total 4, then one request with the cursor', async () => {
    routeFetch(fetchMock, {
      [`GET ${DIALOG_URL}`]: json(200, FIRST),
      [`GET ${DIALOG_URL}&cursor=C1`]: json(200, SECOND),
    });
    const { result } = renderHook(() => useBookings(DIALOG, { limit: 2 }), { wrapper: manager });
    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current).toMatchObject({
      total: 4,
      hasNextPage: true,
      isLoading: false,
      isFetchingNextPage: false,
      error: null,
    });
    expect(urls()).toStrictEqual([DIALOG_URL]);
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.items).toHaveLength(4));
    expect(urls()).toStrictEqual([DIALOG_URL, `${DIALOG_URL}&cursor=C1`]);
    expect(result.current.items.map((row) => row.customer_name)).toStrictEqual([
      'Ma Su',
      'Ko Phyo',
      'Ma Su',
      'Ko Phyo',
    ]);
    expect([result.current.total, result.current.hasNextPage]).toStrictEqual([4, false]);
    // No next page: asking again sends nothing.
    await act(() => result.current.fetchNextPage());
    expect(urls()).toHaveLength(2);
  });

  it('returns exactly the eight members and no pending flag', async () => {
    routeFetch(fetchMock, { [`GET ${DIALOG_URL}`]: json(200, SECOND) });
    const { result } = renderHook(() => useBookings(DIALOG, { limit: 2 }), { wrapper: manager });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(Object.keys(result.current).sort()).toStrictEqual(
      [
        'error',
        'fetchNextPage',
        'hasNextPage',
        'isFetchingNextPage',
        'isLoading',
        'items',
        'refetch',
        'total',
      ].sort(),
    );
  });

  it('Scenario: Turned off — no request even after fetchNextPage and refetch, and not loading', async () => {
    const { result } = renderHook(() => useBookings(DIALOG, { enabled: false, limit: 2 }), {
      wrapper: manager,
    });
    await act(async () => {
      await result.current.fetchNextPage();
      await result.current.refetch();
    });
    expect(urls()).toStrictEqual([]);
    expect(result.current).toMatchObject({
      items: [],
      total: null,
      hasNextPage: false,
      isLoading: false,
      isFetchingNextPage: false,
      error: null,
    });
  });

  it('Scenario: A user without a booking code — no request, nothing loading', async () => {
    const { result } = renderHook(() => useBookings(DIALOG, { limit: 2 }), {
      wrapper: wrapperOf(['customer.view']),
    });
    await act(async () => {
      await result.current.refetch();
    });
    expect(urls()).toStrictEqual([]);
    expect([result.current.items, result.current.total, result.current.isLoading]).toStrictEqual([
      [],
      null,
      false,
    ]);
  });

  it('any booking code opens it — booking.create alone is enough', async () => {
    routeFetch(fetchMock, { [`GET ${DIALOG_URL}`]: json(200, SECOND) });
    const { result } = renderHook(() => useBookings(DIALOG, { limit: 2 }), {
      wrapper: wrapperOf(['booking.create']),
    });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
  });

  it('Scenario: A limit outside 1 – 100 sends nothing and the error names limit; 100 is sent', async () => {
    for (const [limit, code, params] of [
      [0, 'too_small', { minimum: 1 }],
      [101, 'too_big', { maximum: 100 }],
    ] as const) {
      const { result } = renderHook(() => useBookings({}, { limit }), { wrapper: manager });
      expect(urls()).toStrictEqual([]);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.error?.problem.errors?.[0]).toStrictEqual({
        field: 'limit',
        code,
        params,
      });
      expect(result.current.error?.status).toBe(400);
    }
    routeFetch(fetchMock, { 'GET /api/v1/bookings?limit=100': json(200, SECOND) });
    const { result } = renderHook(() => useBookings({}, { limit: 100 }), { wrapper: manager });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(urls()).toStrictEqual(['/api/v1/bookings?limit=100']);
  });

  it('a fractional limit is no request either', () => {
    const { result } = renderHook(() => useBookings({}, { limit: 2.5 }), { wrapper: manager });
    expect(urls()).toStrictEqual([]);
    expect(result.current.error?.problem.errors?.[0]?.field).toBe('limit');
  });

  it('Scenario: A new filter starts from the first page', async () => {
    const other = `/api/v1/bookings?employee_id=${MIN}&status=1&from=2026-10-05&limit=2`;
    routeFetch(fetchMock, {
      [`GET ${DIALOG_URL}`]: json(200, FIRST),
      [`GET ${DIALOG_URL}&cursor=C1`]: json(200, SECOND),
      [`GET ${other}`]: json(200, { items: [item(0, 'Ko Phyo')], next_cursor: null, total: 1 }),
    });
    const { result, rerender } = renderHook(({ filter }) => useBookings(filter, { limit: 2 }), {
      wrapper: manager,
      initialProps: { filter: DIALOG },
    });
    await waitFor(() => expect(result.current.items).toHaveLength(2));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.items).toHaveLength(4));
    rerender({ filter: { ...DIALOG, employee_id: MIN } });
    await waitFor(() => expect(result.current.total).toBe(1));
    expect(urls().at(-1)).toBe(other);
    expect(urls().filter((url) => url.includes('cursor='))).toHaveLength(1);
  });

  it('an error answer is returned as the problem, with nothing read', async () => {
    routeFetch(fetchMock, {
      [`GET ${DIALOG_URL}`]: json(403, {
        type: 'about:blank',
        title: '',
        status: HttpStatus.FORBIDDEN,
        code: 'forbidden',
        request_id: '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70',
      }),
    });
    const { result } = renderHook(() => useBookings(DIALOG, { limit: 2 }), { wrapper: manager });
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error?.problem.code).toBe('forbidden');
    expect([result.current.items, result.current.total, result.current.isLoading]).toStrictEqual([
      [],
      null,
      false,
    ]);
  });
});
