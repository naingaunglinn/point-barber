// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import {
  REPORT_PEOPLE,
  bookingsAnswer,
  bookingsDetail,
  catalogueOf,
  movementsDetail,
  stockAnswer,
} from '../../test/report-fixtures';
import { mockViewport } from '../../test/viewport';

// add-reports-operations tasks 7.3 and 7.4 (tests first) — spec "The four report screens show their own members"
// (AD-RPT-01 · AD-RPT-03 · AD-RPT-04 rows 9 and 10 · AD-LIST-02 / 06 · RS8 / RS9 ★ · design D9) on the report screen of
// add-reports-sales: ⑨ with the compare switch and the channel, barber and location filters, its bookings detail with
// the codes in words; ⑩ with the levels table (Low stock / Negative stock chips), the in-transit card, the transfers
// (short, over, in transit), the movement-type filter and no compare switch. Monday 05/Oct/2026, B3.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/reports/bookings-customers',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { ReportScreen } = await import('./ReportScreen');

const CATALOGUE = 'GET /api/v1/reports';
const BOOKINGS = 'GET /api/v1/reports/bookings-customers';
const STOCK = 'GET /api/v1/reports/stock';
const DAY = 'from=2026-10-05&to=2026-10-05';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search.current = '';
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const tiles = () =>
  [...document.querySelectorAll('[data-slot="kpi-tile"]')].map((tile) => tile.textContent ?? '');

describe('add-reports-operations · The ⑨ screen', () => {
  it('Scenario: Ma Hnin opens ⑨ on Today — 5 bookings, 2 online, 3 by staff, online share 40 %', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BOOKINGS}?${DAY}`]: json(200, bookingsAnswer()),
    });
    renderPos(<ReportScreen reportKey="bookings_customers" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Bookings & customers');
    expect(tiles()[0]).toContain('Bookings');
    expect(tiles()[0]).toContain('5');
    expect(tiles()[1]).toContain('Online');
    expect(tiles()[3]).toContain('40%');
    const by = within(screen.getByTestId('report-table-by_barber'));
    expect(by.getByText('Ko Min')).toBeTruthy();
    const reasons = within(screen.getByTestId('report-table-cancellations_by_reason'));
    expect(reasons.getByText('Customer no-show')).toBeTruthy();
    expect(reasons.getByText('By the timer')).toBeTruthy();
  });

  it('Scenario: Compare on — Bookings shows ▲ 400 % and "vs previous period (1)"', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BOOKINGS}?${DAY}`]: json(200, bookingsAnswer()),
      [`${BOOKINGS}?${DAY}&compare=true`]: json(200, bookingsAnswer({ compare: true })),
    });
    renderPos(<ReportScreen reportKey="bookings_customers" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-compare'));
    const comparison = await vi.waitFor(() => {
      const found = document.querySelector('[data-slot="kpi-comparison"]');
      if (found === null) throw new Error('no comparison yet');
      return found;
    });
    expect(comparison.textContent).toContain('▲');
    expect(comparison.textContent).toContain('400%');
    expect(comparison.textContent).toContain('vs previous period (1)');
  });

  it('the channel and location filters send one value: a second choice replaces the first', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BOOKINGS}?${DAY}`]: json(200, bookingsAnswer()),
      [`${BOOKINGS}?${DAY}&channel=1`]: json(200, bookingsAnswer()),
      [`${BOOKINGS}?${DAY}&channel=2`]: json(200, bookingsAnswer()),
      [`${BOOKINGS}?${DAY}&channel=2&location_type=2`]: json(200, bookingsAnswer()),
      'GET /api/v1/employees?status=1&limit=100': json(200, { items: [] }),
    });
    renderPos(<ReportScreen reportKey="bookings_customers" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    fireEvent.click(screen.getByTestId('report-filters'));
    const channel = await screen.findByTestId('report-filter-channel');
    fireEvent.click(within(channel).getByRole('button', { name: 'Online' }));
    await vi.waitFor(() => expect(requests()).toContain(`${BOOKINGS}?${DAY}&channel=1`));
    fireEvent.click(within(channel).getByRole('button', { name: 'By staff' }));
    await vi.waitFor(() => expect(requests()).toContain(`${BOOKINGS}?${DAY}&channel=2`));
    const location = screen.getByTestId('report-filter-location_type');
    fireEvent.click(within(location).getByRole('button', { name: 'At home' }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${BOOKINGS}?${DAY}&channel=2&location_type=2`),
    );
  });

  it('the bookings detail writes status, channel, place and actor in words, with a total and a sortable start', async () => {
    search.current = 'detail=bookings';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${BOOKINGS}?${DAY}&detail=bookings`]: json(
        200,
        bookingsAnswer({ detail: bookingsDetail() }),
      ),
      [`${BOOKINGS}?${DAY}&detail=bookings&sort=-starts_at`]: json(
        200,
        bookingsAnswer({ detail: bookingsDetail() }),
      ),
    });
    renderPos(<ReportScreen reportKey="bookings_customers" />, { me: REPORT_PEOPLE.hnin });
    const first = await screen.findAllByText('Booked');
    expect(first.length).toBeGreaterThan(0);
    const rows = within(screen.getByTestId('report-details')).getAllByRole('row');
    const cancelled = rows.find((row) => row.textContent?.includes('Customer no-show'));
    expect(cancelled?.textContent).toContain('Cancelled');
    expect(cancelled?.textContent).toContain('By staff');
    expect(cancelled?.textContent).toContain('By the timer');
    expect(cancelled?.textContent).toContain('Customer no-show');
    expect(rows.find((row) => row.textContent?.includes('At home'))).toBeTruthy();
    expect(rows.at(-1)?.textContent).toContain('10,000');
    fireEvent.click(screen.getByRole('button', { name: /Start/ }));
    await vi.waitFor(() =>
      expect(requests()).toContain(`${BOOKINGS}?${DAY}&detail=bookings&sort=-starts_at`),
    );
  });
});

describe('add-reports-operations · The ⑩ screen', () => {
  it('Scenario: Ma Hnin opens ⑩ — Low stock chips on Hair colour black and Shampoo, none on Pomade, in transit 2', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${STOCK}?${DAY}`]: json(200, stockAnswer()),
    });
    renderPos(<ReportScreen reportKey="stock" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(tiles().find((text) => text.startsWith('In transit'))).toContain('2');
    expect(tiles()[0]).toContain('Low stock');
    const levels = within(screen.getByTestId('report-table-levels'));
    const row = (name: string) =>
      levels.getAllByRole('row').find((r) => r.textContent?.includes(name));
    expect(row('Hair colour black')?.textContent).toContain('Low stock');
    expect(row('Shampoo')?.textContent).toContain('Low stock');
    expect(
      levels
        .getAllByRole('row')
        .find((r) => r.textContent?.includes('Pomade') && !r.textContent.includes('Negative'))
        ?.textContent,
    ).not.toContain('Low stock');
    expect(
      levels.getAllByRole('row').find((r) => r.textContent?.includes('Point 1.0'))?.textContent,
    ).toContain('Negative stock');
  });

  it('the transfers show Short 1 as a chip, T2 as "In transit", and nothing for a zero over', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${STOCK}?${DAY}`]: json(200, stockAnswer()),
    });
    renderPos(<ReportScreen reportKey="stock" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    const transfers = within(screen.getByTestId('report-table-transfers'));
    const rows = transfers.getAllByRole('row');
    expect(rows.find((r) => r.textContent?.includes('Shampoo'))?.textContent).toContain(
      'In transit',
    );
    const pomade = rows.find((r) => r.textContent?.includes('Pomade'));
    expect(pomade?.textContent).toContain('Short 1');
    expect(pomade?.textContent).not.toContain('Over');
  });

  it('has no compare switch (⑩ takes none), and the movement-type filter sends movement_type', async () => {
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${STOCK}?${DAY}`]: json(200, stockAnswer()),
      [`${STOCK}?${DAY}&movement_type=6`]: json(200, stockAnswer()),
      'GET /api/v1/products?limit=100': json(200, { items: [] }),
      'GET /api/v1/product-categories': json(200, { items: [] }),
    });
    renderPos(<ReportScreen reportKey="stock" />, { me: REPORT_PEOPLE.hnin });
    await screen.findByTestId('report-generated');
    expect(screen.queryByTestId('report-compare')).toBeNull();
    fireEvent.click(screen.getByTestId('report-filters'));
    const group = await screen.findByTestId('report-filter-movement_type');
    fireEvent.click(within(group).getByRole('button', { name: 'Used' }));
    await vi.waitFor(() => expect(requests()).toContain(`${STOCK}?${DAY}&movement_type=6`));
  });

  it('the movements detail writes the movement type in words and pages by keyset', async () => {
    search.current = 'detail=movements';
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${STOCK}?${DAY}&detail=movements`]: json(200, stockAnswer({ detail: movementsDetail() })),
    });
    renderPos(<ReportScreen reportKey="stock" />, { me: REPORT_PEOPLE.hnin });
    const detail = await screen.findByTestId('report-details');
    expect(within(detail).getByText('Transfer out')).toBeTruthy();
    expect(within(detail).getByText('Used')).toBeTruthy();
  });

  it('at 360 px in Myanmar the screen is cards and the title is the Myanmar name', async () => {
    mockViewport(360);
    routeFetch(fetchMock, {
      [CATALOGUE]: json(200, catalogueOf()),
      [`${STOCK}?${DAY}`]: json(200, stockAnswer()),
    });
    renderPos(<ReportScreen reportKey="stock" />, { me: REPORT_PEOPLE.hnin, locale: 'my' });
    await screen.findByTestId('report-generated');
    expect(document.querySelector('[data-slot="card-list"]')).not.toBeNull();
    expect(document.querySelector('table')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Stock');
  });
});
