// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BARBERS, BOOKING_IDS, BOOKING_PEOPLE } from '../../test/booking-fixtures';
import { IDS } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { mockViewport } from '../../test/viewport';

// add-staff-booking task 7.1 — the drawer is addressable: `?drawer=booking:new[&employee=&starts_at=]` opens it
// over the page, the prefill chooses the barber, and Close takes the drawer's parameters out of the address
// and keeps the page's own (AD-NAV-06 · design D12).
const state = vi.hoisted(() => ({ search: '', replace: vi.fn<(address: string) => void>() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: state.replace, refresh: vi.fn() }),
  usePathname: () => '/bookings',
  useSearchParams: () => new URLSearchParams(state.search),
}));
const { BookingDrawerHost } = await import('./BookingDrawerHost');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  state.replace.mockReset();
  fetchMock.mockReset();
  routeFetch(fetchMock, {
    [`GET /api/v1/employees/pickable?branch_id=${IDS.B3}&date=2026-10-05`]: json(200, {
      items: BARBERS,
    }),
  });
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('add-staff-booking · BookingDrawerHost', () => {
  it('Scenario: an address without the drawer shows nothing', () => {
    state.search = 'from=2026-10-05';
    renderPos(<BookingDrawerHost />, { me: BOOKING_PEOPLE.hnin });
    expect(screen.queryByTestId('booking-drawer')).toBeNull();
  });

  it('Scenario: the address opens the drawer with the barber of the prefill chosen', async () => {
    state.search = `drawer=booking:new&employee=${BOOKING_IDS.MIN}`;
    renderPos(<BookingDrawerHost />, { me: BOOKING_PEOPLE.hnin });
    expect(await screen.findByTestId('booking-drawer')).toBeTruthy();
    const radio = await screen.findByTestId(`booking-barber-${BOOKING_IDS.MIN}`);
    expect(radio.getAttribute('aria-checked')).toBe('true');
  });

  it("Scenario: Close takes the drawer out of the address and keeps the page's parameters", async () => {
    state.search = 'from=2026-10-05&drawer=booking:new';
    renderPos(<BookingDrawerHost />, { me: BOOKING_PEOPLE.hnin });
    await screen.findByTestId('booking-drawer');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(state.replace).toHaveBeenCalledWith('/bookings?from=2026-10-05');
  });
});
