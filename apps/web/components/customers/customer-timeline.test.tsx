// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CUSTOMER_IDS,
  PEOPLE,
  bookingEntry,
  noShowEntry,
  saleEntry,
  startedVisitEntry,
  timelinePage,
  visitEntry,
} from '../../test/customer-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => `/customers/${CUSTOMER_IDS.MA_SU}`,
  useSearchParams: () => new URLSearchParams(),
}));
const { CustomerTimeline } = await import('./CustomerTimeline');

// add-customer-management task 4.7 — "The timeline lists bookings, visits and visit-less sales newest first"
// (P3.CUS.09 · AD-CMP-11 · AD-CUS-02 · design D10 / D11): the 12/Oct booking first with "Haircut, Shave" and
// 13,000 Ks, the no-show entry with "Customer no-show", the visit with its receipt number, Load more on
// `next_cursor`, and the empty state.
const PATH = `GET /api/v1/customers/${CUSTOMER_IDS.MA_SU}/timeline?limit=25`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const entries = () => screen.getAllByTestId('customer-timeline-entry');
const render = (locale: 'en' | 'my' = 'en') =>
  renderPos(<CustomerTimeline customerId={CUSTOMER_IDS.MA_SU} />, { me: PEOPLE.hnin, locale });

describe('The History tab — the timeline', () => {
  it('Scenario: the 12/Oct booking comes first with its services and 13,000 Ks; the no-show names its reason; the visit shows its receipt number', async () => {
    routeFetch(fetchMock, {
      [PATH]: json(200, timelinePage([bookingEntry(), noShowEntry(), visitEntry()])),
    });
    render();
    await screen.findByTestId('customer-timeline');
    await vi.waitFor(() => expect(entries()).toHaveLength(3));
    const [booking, noShow, visit] = entries();
    expect(booking?.getAttribute('data-entry-type')).toBe('booking');
    expect(booking?.textContent).toContain('12/Oct/2026');
    expect(booking?.textContent).toContain('Haircut, Shave');
    expect(booking?.textContent).toContain('13,000 Ks');
    expect(booking?.textContent).toContain('Booked');
    expect(booking?.textContent).toContain('Ko Aung');
    expect(noShow?.textContent).toContain('Cancelled');
    expect(noShow?.textContent).toContain('Customer no-show');
    expect(visit?.getAttribute('data-entry-type')).toBe('visit');
    expect(visit?.textContent).toContain('B3-2026-SEP-00012');
    expect(visit?.textContent).toContain('10,000 Ks');
    expect(visit?.textContent).toContain('Finished');
  });

  it('shows a visit-less sale with its receipt number and no barber, and a visit not finished without receipt or amount', async () => {
    routeFetch(fetchMock, { [PATH]: json(200, timelinePage([saleEntry(), startedVisitEntry()])) });
    render();
    await vi.waitFor(() => expect(entries()).toHaveLength(2));
    const [sale, open] = entries();
    expect(sale?.getAttribute('data-entry-type')).toBe('sale');
    expect(sale?.textContent).toContain('B3-2026-SEP-00007');
    expect(sale?.textContent).toContain('4,000 Ks');
    expect(sale?.textContent).not.toContain('Ko Aung');
    expect(open?.textContent).toContain('In service');
    expect(open?.textContent).not.toContain('Ks');
  });

  it('reads the services and the reason in Myanmar', async () => {
    routeFetch(fetchMock, { [PATH]: json(200, timelinePage([bookingEntry(), noShowEntry()])) });
    render('my');
    await vi.waitFor(() => expect(entries()).toHaveLength(2));
    const [booking, noShow] = entries();
    expect(booking?.textContent).toContain('ဆံပင်ညှပ်၊ မုတ်ဆိတ်ရိတ်');
    expect(booking?.textContent).toContain('ကြိုတင်ချိန်းဆိုမှု');
    expect(noShow?.textContent).toContain('ဧည့်သည် မလာ');
  });

  it('Load more asks for the next page after next_cursor and keeps the entries shown', async () => {
    routeFetch(fetchMock, {
      [PATH]: json(200, timelinePage([bookingEntry()], 'c1')),
      [`${PATH}&cursor=c1`]: json(200, timelinePage([visitEntry()])),
    });
    render();
    await vi.waitFor(() => expect(entries()).toHaveLength(1));
    fireEvent.click(screen.getByTestId('customer-timeline-more'));
    await vi.waitFor(() => expect(entries()).toHaveLength(2));
    expect(entries().map((entry) => entry.getAttribute('data-entry-type'))).toStrictEqual([
      'booking',
      'visit',
    ]);
    expect(screen.queryByTestId('customer-timeline-more')).toBeNull();
  });

  it('shows no Load more on the last page, and the empty state when the customer has no entry', async () => {
    routeFetch(fetchMock, { [PATH]: json(200, timelinePage([])) });
    render();
    const list = await screen.findByTestId('customer-timeline');
    await vi.waitFor(() =>
      expect(within(list).getByText('No bookings or sales at your branches yet.')).toBeTruthy(),
    );
    expect(screen.queryByTestId('customer-timeline-more')).toBeNull();
  });

  it('shows the error state with Retry when the first page fails', async () => {
    routeFetch(fetchMock, { [PATH]: json(500, problem(500, 'internal_error')) });
    render();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
