// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BookingStatus } from '@point/shared';

import { BOOKING_IDS, BOOKING_PEOPLE, bookingOf } from '../../test/booking-fixtures';
import { meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-booking-reschedule-cancel task 6.1 — the *Reschedule* action of the detail (AD-BKG-03 · AD-PERM-02 ·
// D-BKG-13): the booked barber and a holder of `booking.update` at the branch see it and it opens the screen of the
// booking; a reader who is neither, and a CANCELLED booking, do not.
const push = vi.fn<(path: string) => void>();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(),
}));
const { BookingDetailView } = await import('./BookingDetailView');

const fetchMock = vi.fn<typeof fetch>();
const GET = `GET /api/v1/bookings/${BOOKING_IDS.BK_SU}`;
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-booking-reschedule-cancel · Reschedule action', () => {
  it('Scenario: Ko Aung and Ma Hnin see Reschedule; it opens /bookings/<id>/reschedule', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.aung });
    fireEvent.click(await screen.findByTestId('booking-reschedule-action'));
    expect(push).toHaveBeenCalledWith(`/bookings/${BOOKING_IDS.BK_SU}/reschedule`);
    cleanup();
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.hnin });
    expect(await screen.findByTestId('booking-reschedule-action')).toBeTruthy();
  });

  it('Scenario: Ko Min (view only) and a CANCELLED booking show no Reschedule', async () => {
    routeFetch(fetchMock, { [GET]: json(200, bookingOf()) });
    const koMin = meOf({
      employee: { ...meOf().employee, id: BOOKING_IDS.MIN, employee_code: 'E005' },
      grants: BOOKING_PEOPLE.aung.grants,
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: koMin });
    await screen.findByTestId('booking-detail');
    expect(screen.queryByTestId('booking-reschedule-action')).toBeNull();
    cleanup();
    routeFetch(fetchMock, {
      [GET]: json(
        200,
        bookingOf({
          status: BookingStatus.CANCELLED,
          cancel: {
            cancelled_at: '2026-10-05T10:00:00+06:30',
            reason: { id: BOOKING_IDS.MIN, name_mm: 'Other', name_en: 'Other', system_code: null },
            note: null,
            actor: 2,
            by_user: null,
          },
        }),
      ),
    });
    renderPos(<BookingDetailView id={BOOKING_IDS.BK_SU} />, { me: BOOKING_PEOPLE.hnin });
    await screen.findByTestId('booking-detail');
    expect(screen.queryByTestId('booking-reschedule-action')).toBeNull();
  });
});
