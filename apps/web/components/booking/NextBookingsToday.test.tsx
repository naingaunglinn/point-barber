// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookingStatus } from '@point/shared';

import { BOOKING_IDS, BOOKING_PEOPLE, bookingOf } from '../../test/booking-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-staff-booking task 8.3 — "Next bookings today" on Today (AD-TODAY-01 item 5 · AD-TODAY-04 · P3.BKG.03): the
// BOOKED and STARTED bookings of today and a booking the customer cancelled ("Cancelled by customer"); a tap
// opens the booking; nothing today shows no section.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { NextBookingsToday } = await import('./NextBookingsToday');

const TODAY = 'GET /api/v1/me/bookings?from=2026-10-05&to=2026-10-05';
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

const cancelled = (actor: number) =>
  bookingOf({
    id: '0199a3f2-0000-7000-8010-000000000003',
    status: BookingStatus.CANCELLED,
    customer_name: 'Ko Htet',
    cancel: {
      cancelled_at: '2026-10-05T09:00:00+06:30',
      reason: {
        id: BOOKING_IDS.MIN,
        name_mm: 'အကြောင်း',
        name_en: 'Changed mind',
        system_code: null,
      },
      note: null,
      actor,
      by_user: null,
    },
  });

describe('add-staff-booking · Next bookings today', () => {
  it('Scenario: Ko Aung has a 2:00 PM booking — "2:00 PM · Ma Su · Haircut", a tap opens it', async () => {
    routeFetch(fetchMock, { [TODAY]: json(200, { items: [bookingOf()] }) });
    renderPos(<NextBookingsToday />, { me: BOOKING_PEOPLE.aung });
    expect(await screen.findByText('Next bookings today')).toBeTruthy();
    const card = await screen.findByRole('button', { name: /2:00 PM · Ma Su · Haircut/ });
    fireEvent.click(card);
    expect(push).toHaveBeenCalledWith(`/bookings/${BOOKING_IDS.BK_SU}`);
  });

  it('Scenario: a booking the customer cancelled reads "Cancelled by customer"; a staff cancel is not listed', async () => {
    routeFetch(fetchMock, {
      [TODAY]: json(200, {
        items: [bookingOf(), cancelled(1), cancelled(2)].map((booking, index) => ({
          ...booking,
          id: `0199a3f2-0000-7000-8010-00000000010${index}`,
        })),
      }),
    });
    renderPos(<NextBookingsToday />, { me: BOOKING_PEOPLE.aung });
    expect(await screen.findAllByTestId('booking-cancelled-by-customer')).toHaveLength(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('Scenario: nothing today — no section', async () => {
    routeFetch(fetchMock, { [TODAY]: json(200, { items: [] }) });
    renderPos(<NextBookingsToday />, { me: BOOKING_PEOPLE.aung });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await vi.waitFor(() => expect(screen.queryByTestId('today-bookings')).toBeNull());
    expect(screen.queryByText('Next bookings today')).toBeNull();
  });
});
