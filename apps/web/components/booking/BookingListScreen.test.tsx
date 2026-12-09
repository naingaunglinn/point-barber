// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type BookingListItem,
  type BookingListPage,
  BookingChannel,
  BookingStatus,
  LocationType,
  ScopeType,
  bookingListPageSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { ALL_BRANCHES } from '@point/ui';

import { BARBERS, BOOKING_IDS, BOOKING_PEOPLE } from '../../test/booking-fixtures';
import { IDS, meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-booking-list tasks 5.1 – 5.6 — the Bookings list screen (AD-BKG-08 · AD-LIST-01 / 02 / 03 / 05 / 06 · AD-CMP-05 /
// 06 / 07 · AD-STATE-01 … 04 · AD-L10N-07 · owners BL2 – BL4): the five B3 rows of spec-fixtures §10.6 on Monday
// 05/Oct/2026, 11:05 AM — columns, flags, totals, filters in the address, a phone's cards under date headings,
// paging, the drawer address, the empty and error states and the 403 page.
const push = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings/list',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { BookingListScreen } = await import('./BookingListScreen');

const B3 = IDS.B3;
const NOW = '2026-10-05T11:05:00+06:30';
const AUNG = { id: BOOKING_IDS.AUNG, display_name: 'Ko Aung' };
const MIN = { id: BOOKING_IDS.MIN, display_name: 'Ko Min' };

function itemOf(n: number, change: Partial<BookingListItem>): BookingListItem {
  return {
    id: `0199b2a4-6c00-7000-8000-00000000000${n}`,
    branch_id: B3,
    business_date: '2026-10-05',
    starts_at: '2026-10-05T10:00:00+06:30',
    ends_at: '2026-10-05T10:45:00+06:30',
    customer_id: FIXTURE_IDS.customers.MA_SU,
    customer_name: 'Ma Su',
    services_label_mm: 'ဆံပင်ညှပ်၊ မုတ်ဆိတ်ရိတ်',
    services_label_en: 'Haircut, Shave',
    booked_employee: AUNG,
    channel: BookingChannel.STAFF,
    location_type: LocationType.BRANCH,
    status: BookingStatus.BOOKED,
    total_amount: 13_000,
    ...change,
  };
}
// (1) Ma Su 13,000 · (4) Ko Phyo 3,000 · (2) Home + Online 14,000 · (5) Cancelled 10,000 · (6) Mg Mg on 06/Oct 10,000.
const ROW_1 = itemOf(1, {});
const ROW_4 = itemOf(4, {
  starts_at: '2026-10-05T11:30:00+06:30',
  ends_at: '2026-10-05T12:00:00+06:30',
  customer_name: 'Ko Phyo',
  services_label_en: 'Shave',
  booked_employee: MIN,
  total_amount: 3_000,
});
const ROW_2 = itemOf(2, {
  starts_at: '2026-10-05T14:00:00+06:30',
  ends_at: '2026-10-05T14:45:00+06:30',
  customer_name: 'Ma Thida',
  services_label_en: 'Haircut',
  channel: BookingChannel.ONLINE,
  location_type: LocationType.HOME,
  total_amount: 14_000,
});
const ROW_5 = itemOf(5, {
  starts_at: '2026-10-05T16:00:00+06:30',
  ends_at: '2026-10-05T16:45:00+06:30',
  customer_name: 'Daw Khin',
  services_label_en: 'Haircut, Hair wash',
  status: BookingStatus.CANCELLED,
  total_amount: 10_000,
});
const ROW_6 = itemOf(6, {
  business_date: '2026-10-06',
  starts_at: '2026-10-06T10:00:00+06:30',
  ends_at: '2026-10-06T10:45:00+06:30',
  customer_name: 'Mg Mg',
  services_label_en: 'Haircut',
  total_amount: 10_000,
});
const FIVE = [ROW_1, ROW_4, ROW_2, ROW_5, ROW_6];

const page = (items: BookingListItem[], nextCursor: string | null = null, total = items.length) =>
  json(
    200,
    bookingListPageSchema.parse({
      items,
      next_cursor: nextCursor,
      total,
    } satisfies BookingListPage),
  );
const LIST = `GET /api/v1/bookings?branch_id=${B3}&sort=starts_at&limit=25`;
const NAMES = `GET /api/v1/employees/pickable?branch_id=${B3}&date=2026-10-05`;
const names = json(200, { items: BARBERS });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  search.current = '';
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/bookings/list');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const bookingRequests = () => requests().filter((request) => request.includes('/api/v1/bookings'));
const render = (options: Parameters<typeof renderPos>[1] = {}) =>
  renderPos(<BookingListScreen />, { me: BOOKING_PEOPLE.hnin, now: NOW, ...options });
const rowOf = (id: string) =>
  within(screen.getByTestId(`booking-row-${id}`).closest('tr') as HTMLElement);

describe('The Bookings list — the table (Ma Hnin, 1280 × 800)', () => {
  it('Scenario: Ma Hnin’s list — 8 columns, 5 rows, the first row in full, row (5) with a muted Cancelled badge', async () => {
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toStrictEqual([
      'Date',
      'Time',
      'Customer',
      'Services',
      'Barber',
      'Channel',
      'Status',
      'Total',
    ]);
    const bodyRows = screen.getAllByRole('row').filter((row) => row.closest('tbody') !== null);
    expect(bodyRows).toHaveLength(5);
    expect(
      rowOf(ROW_1.id)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toStrictEqual([
      '05/Oct/2026',
      '10:00 – 10:45 AM',
      'Ma Su',
      'Haircut, Shave',
      'Ko Aung',
      'Staff',
      'Booked',
      '13,000',
    ]);
    const cancelled = rowOf(ROW_5.id).getByText('Cancelled');
    expect(cancelled.closest('[data-slot="status-badge"]')?.getAttribute('data-tone')).toBe(
      'muted',
    );
    expect(title()).toBe('Bookings list');
  });

  it('Scenario: the page total — 50,000 (13,000 + 3,000 + 14,000 + 10,000 + 10,000), cancelled rows included', async () => {
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    const totals = document.querySelector('[data-slot="totals"]');
    expect(totals?.textContent).toBe('50,000');
  });

  it('shows the Home and Online flags beside the customer of row (2)', async () => {
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names });
    render();
    await screen.findByTestId(`booking-row-${ROW_2.id}`);
    const flags = [
      ...screen.getByTestId(`booking-row-${ROW_2.id}`).querySelectorAll('[data-slot="flag-chip"]'),
    ];
    expect(flags.map((flag) => flag.textContent)).toStrictEqual(['Home service', 'Online booking']);
    expect(
      screen.getByTestId(`booking-row-${ROW_1.id}`).querySelectorAll('[data-slot="flag-chip"]'),
    ).toHaveLength(0);
  });

  it('Scenario: Filters in the address — Booked, Online and the Home switch: status=1&channel=1&location_type=2, row (2) only', async () => {
    const FILTERED = `GET /api/v1/bookings?branch_id=${B3}&status=1&channel=1&location_type=2&sort=starts_at&limit=25`;
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names, [FILTERED]: page([ROW_2]) });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    fireEvent.click(screen.getByRole('button', { name: 'Booked' }));
    fireEvent.click(
      within(screen.getByTestId('booking-list-channel')).getByRole('button', { name: 'Online' }),
    );
    fireEvent.click(screen.getByTestId('booking-list-home'));
    await vi.waitFor(() => expect(requests()).toContain(FILTERED));
    await screen.findByTestId(`booking-row-${ROW_2.id}`);
    expect(screen.queryByTestId(`booking-row-${ROW_1.id}`)).toBeNull();
    const params = new URLSearchParams(window.location.search);
    expect(params.getAll('status')).toStrictEqual(['1']);
    expect(params.getAll('channel')).toStrictEqual(['1']);
    expect(params.get('home')).toBe('1');
    expect(params.get('branch')).toBe(B3);
  });

  it('Scenario: A name typed in Zawgyi — the request’s q is the Unicode text (the box keeps what was typed)', async () => {
    const q = new URLSearchParams({ q: 'မြန်မာ' }).toString();
    const SEARCHED = `GET /api/v1/bookings?branch_id=${B3}&${q}&sort=starts_at&limit=25`;
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names, [SEARCHED]: page([ROW_6]) });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Name or phone' }), {
      target: { value: 'ျမန္မာ' },
    });
    await vi.waitFor(() => expect(requests()).toContain(SEARCHED));
    await screen.findByTestId(`booking-row-${ROW_6.id}`);
  });

  it('keeps the barber, the channel and the sort in the address and reads them back', async () => {
    search.current = `branch=${B3}&employee=${BOOKING_IDS.AUNG}&channel=2&sort=-starts_at&status=1&status=9`;
    window.history.replaceState(null, '', `/bookings/list?${search.current}`);
    const OWN = `GET /api/v1/bookings?branch_id=${B3}&employee_id=${BOOKING_IDS.AUNG}&status=1&channel=2&sort=-starts_at&limit=25`;
    routeFetch(fetchMock, { [OWN]: page([ROW_1]), [NAMES]: names });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    expect(bookingRequests()).toStrictEqual([OWN]);
  });

  it('Scenario: All branches for the admin — no branch_id is sent', async () => {
    const admin = meOf({
      grants: [{ code: 'booking.view', scope_type: ScopeType.COMPANY, branch_ids: [] }],
    });
    const ALL = 'GET /api/v1/bookings?sort=starts_at&limit=25';
    routeFetch(fetchMock, { [ALL]: page(FIVE) });
    render({ me: admin, branchId: ALL_BRANCHES });
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    expect(bookingRequests()).toStrictEqual([ALL]);
    expect(window.location.search).not.toContain('branch=');
    expect(screen.queryByTestId('booking-list-barber')).toBeNull();
  });

  it('sorts by start time: the Date header asks for -starts_at first', async () => {
    const DESC = `GET /api/v1/bookings?branch_id=${B3}&sort=-starts_at&limit=25`;
    routeFetch(fetchMock, {
      [LIST]: page(FIVE),
      [NAMES]: names,
      [DESC]: page([...FIVE].reverse()),
    });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    fireEvent.click(
      within(screen.getAllByRole('columnheader')[0] as HTMLElement).getByRole('button'),
    );
    await vi.waitFor(() => expect(requests()).toContain(DESC));
    expect(new URLSearchParams(window.location.search).get('sort')).toBe('-starts_at');
  });

  it('Scenario: A row opens the detail — the address gains drawer=booking:<id> and keeps the filters', async () => {
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names });
    render();
    const name = await screen.findByTestId(`booking-row-${ROW_1.id}`);
    fireEvent.click(name);
    expect(push).toHaveBeenCalledTimes(1);
    const address = String(push.mock.calls[0]?.[0]);
    expect(address.startsWith('/bookings/list?')).toBe(true);
    const params = new URLSearchParams(address.split('?')[1]);
    expect(params.get('drawer')).toBe(`booking:${ROW_1.id}`);
    expect(params.get('branch')).toBe(B3);
  });
});

describe('The Bookings list — columns by width', () => {
  it('Scenario: Seven columns on a tablet — Channel is not one of them', async () => {
    mockViewport(800);
    routeFetch(fetchMock, { [LIST]: page(FIVE), [NAMES]: names });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    const headers = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(headers).toHaveLength(7);
    expect(headers).not.toContain('Channel');
    expect(headers.at(-1)).toBe('Total');
  });
});

describe('The Bookings list — cards on a phone (Ko Aung, 360 × 800)', () => {
  it('Scenario: Cards on a phone — "Mon, 05/Oct/2026" over four cards, the first "10:00 AM · Ma Su · Haircut, Shave · Booked", then "Tue, 06/Oct/2026" over one', async () => {
    mockViewport(360);
    routeFetch(fetchMock, { [LIST]: page(FIVE) });
    render({ me: BOOKING_PEOPLE.aung });
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toStrictEqual([
      'Mon, 05/Oct/2026',
      'Tue, 06/Oct/2026',
    ]);
    const monday = within(screen.getByTestId('booking-list-2026-10-05'));
    expect(monday.getAllByRole('listitem')).toHaveLength(4);
    const first = monday.getAllByRole('listitem')[0] as HTMLElement;
    expect(first.textContent).toBe('10:00 AMMa SuHaircut, ShaveBooked');
    expect(
      within(screen.getByTestId('booking-list-2026-10-06')).getAllByRole('listitem'),
    ).toHaveLength(1);
    fireEvent.click(within(first).getByRole('button'));
    expect(String(push.mock.calls[0]?.[0])).toContain(`drawer=booking:${ROW_1.id}`);
  });
});

describe('The Bookings list — paging', () => {
  it('Scenario: The next page — 30 bookings: 25, then 5 with the total 30, and Next disabled', async () => {
    const many = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) =>
        itemOf(0, {
          id: `0199b2a4-6c00-7000-8000-${String(from + i).padStart(12, '0')}`,
          customer_name: `Guest ${from + i}`,
          total_amount: 1_000,
        }),
      );
    const SECOND = `GET /api/v1/bookings?branch_id=${B3}&sort=starts_at&limit=25&cursor=C2`;
    routeFetch(fetchMock, {
      [LIST]: page(many(1, 25), 'C2', 30),
      [SECOND]: page(many(26, 5), null, 30),
      [NAMES]: names,
    });
    render();
    await screen.findByText('Guest 1');
    expect(screen.getByText('Total 30')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('Guest 26');
    expect(screen.queryByText('Guest 1')).toBeNull();
    expect(screen.getAllByRole('row').filter((row) => row.closest('tbody') !== null)).toHaveLength(
      5,
    );
    expect(screen.getByText('Total 30')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Next' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('The Bookings list — states', () => {
  it('Scenario: Nothing in the range — the text with New booking for a booking.create holder, the text alone for Ko Aung', async () => {
    routeFetch(fetchMock, { [LIST]: page([]), [NAMES]: names });
    render();
    await screen.findByText('No bookings for these dates.');
    fireEvent.click(screen.getByRole('button', { name: 'New booking' }));
    expect(String(push.mock.calls[0]?.[0])).toContain('drawer=booking:new');
    cleanup();
    render({ me: BOOKING_PEOPLE.aung });
    await screen.findByText('No bookings for these dates.');
    expect(screen.queryByRole('button', { name: 'New booking' })).toBeNull();
  });

  it('Scenario: Nothing found — a search without a match shows "No booking matches this search."', async () => {
    const q = new URLSearchParams({ q: 'Daw Khin' }).toString();
    routeFetch(fetchMock, {
      [LIST]: page(FIVE),
      [NAMES]: names,
      [`GET /api/v1/bookings?branch_id=${B3}&${q}&sort=starts_at&limit=25`]: page([]),
    });
    render();
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Name or phone' }), {
      target: { value: 'Daw Khin' },
    });
    await screen.findByText('No booking matches this search.');
    expect(screen.queryByText('No bookings for these dates.')).toBeNull();
  });

  it('Scenario: The server fails — the error state with Retry and the error ID, and Retry sends the same request again', async () => {
    let calls = 0;
    routeFetch(fetchMock, {
      [LIST]: () => {
        calls += 1;
        return calls === 1 ? json(500, problem(500, 'internal_error')) : page(FIVE);
      },
      [NAMES]: names,
    });
    render();
    await screen.findByText(/0199A3F2|0199a3f2/i);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId(`booking-row-${ROW_1.id}`);
    expect(bookingRequests()).toStrictEqual([LIST, LIST]);
  });

  it('Scenario: No booking code — the 403 page and no request', async () => {
    routeFetch(fetchMock, {});
    render({ me: meOf({ grants: [] }) });
    await screen.findByText(/You don't have access to this page/);
    expect(requests()).toStrictEqual([]);
  });
});

function title(): string {
  return document.querySelector('title')?.textContent ?? '';
}
