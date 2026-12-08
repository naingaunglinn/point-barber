// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BOOKING_IDS, BOOKING_PEOPLE, bookingOf } from '../../../../test/booking-fixtures';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';
import { mockViewport } from '../../../../test/viewport';

// add-staff-booking task 8.2 — My bookings (P3.BKG.03 · AD-LAY-05 · AD-STATE-02): grouped by date, each card with
// time, customer, services, the status badge and the 🏠 Home / 🌐 Online flags, *New booking* as the primary
// action (it opens the drawer address), the empty state and the error state with Retry.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingsScreen } = await import('./bookings-screen');

const MINE = 'GET /api/v1/me/bookings';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(360);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-staff-booking · My bookings', () => {
  it('Scenario: Ko Aung has a booking today and an online home one tomorrow — two date groups', async () => {
    const home = bookingOf({
      id: '0199a3f2-0000-7000-8010-000000000002',
      business_date: '2026-10-06',
      channel: 1,
      created_by: null,
      location_type: 2,
      home_address: 'No. 5, Test Lane',
      starts_at: '2026-10-06T11:00:00+06:30',
      ends_at: '2026-10-06T11:30:00+06:30',
      block_starts_at: '2026-10-06T11:00:00+06:30',
      block_ends_at: '2026-10-06T11:30:00+06:30',
      customer_name: 'Ko Htet',
    });
    routeFetch(fetchMock, { [MINE]: json(200, { items: [bookingOf(), home] }) });
    renderPos(<BookingsScreen />, { me: BOOKING_PEOPLE.aung });
    const today = await screen.findByTestId('bookings-2026-10-05');
    expect(today.textContent).toContain('2:00 PM · Ma Su');
    expect(today.textContent).toContain('Haircut');
    const tomorrow = screen.getByTestId('bookings-2026-10-06');
    expect(tomorrow.textContent).toContain('11:00 AM · Ko Htet');
    expect(within(tomorrow).getByText('Home service')).toBeTruthy();
    expect(within(tomorrow).getByText('Online booking')).toBeTruthy();
    expect(within(today).queryByText('Home service')).toBeNull();
  });

  it('Scenario: a card opens the booking', async () => {
    routeFetch(fetchMock, { [MINE]: json(200, { items: [bookingOf()] }) });
    renderPos(<BookingsScreen />, { me: BOOKING_PEOPLE.aung });
    const group = await screen.findByTestId('bookings-2026-10-05');
    fireEvent.click(within(group).getByRole('button', { name: /Ma Su/ }));
    expect(push).toHaveBeenCalledWith(`/bookings/${BOOKING_IDS.BK_SU}`);
  });

  it('Scenario: New booking, the primary action, opens the drawer over this page', async () => {
    routeFetch(fetchMock, { [MINE]: json(200, { items: [] }) });
    renderPos(<BookingsScreen />, { me: BOOKING_PEOPLE.aung });
    await screen.findByText('No bookings yet');
    fireEvent.click(screen.getAllByRole('button', { name: 'New booking' })[0] as HTMLElement);
    expect(push).toHaveBeenCalledWith('/?drawer=booking:new');
  });

  it('Scenario: no booking — the empty state, no list', async () => {
    routeFetch(fetchMock, { [MINE]: json(200, { items: [] }) });
    renderPos(<BookingsScreen />, { me: BOOKING_PEOPLE.aung });
    expect(await screen.findByText('No bookings yet')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('Scenario: the first load fails — the error state, Retry reads again', async () => {
    let reads = 0;
    routeFetch(fetchMock, {
      [MINE]: () => {
        reads += 1;
        return reads === 1
          ? json(500, problem(500, 'internal_error'))
          : json(200, { items: [bookingOf()] });
      },
    });
    renderPos(<BookingsScreen />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByTestId('bookings-2026-10-05')).toBeTruthy();
  });
});
