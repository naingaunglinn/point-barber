// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { BOOKING_PEOPLE } from '../../test/booking-fixtures';
import { meOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-booking-list task 5.1 — "The Calendar group lists the Bookings list for holders of a booking code" (AD-NAV-02 ·
// AD-NAV-03 · AD-PERM-02 · design D7): the rail module Calendar with its item, the active item by the path prefix
// `/bookings/list` (while `/bookings/<id>` stays #36's), and the More screen's Calendar group.
const pathname = vi.hoisted(() => ({ current: '/today' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => pathname.current,
  useSearchParams: () => new URLSearchParams(),
}));
const { useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  pathname.current = '/today';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function RailProbe() {
  const rail = useStaffRail();
  const calendar = rail.nav.find((module) => module.key === 'calendar');
  return (
    <output data-testid="rail">
      {JSON.stringify({
        keys: rail.nav.map((module) => module.key),
        calendar:
          calendar === undefined
            ? null
            : { label: calendar.label, href: calendar.href, items: calendar.items },
        activeKey: rail.activeKey ?? null,
        activeItemKey: rail.activeItemKey ?? null,
      })}
    </output>
  );
}
interface Rail {
  keys: string[];
  calendar: {
    label: string;
    href: string;
    items: { key: string; label: string; href: string }[];
  } | null;
  activeKey: string | null;
  activeItemKey: string | null;
}
const railOf = (me: MeResponse, locale: 'en' | 'my' = 'en'): Rail => {
  renderPos(<RailProbe />, { me, locale });
  return JSON.parse(screen.getByTestId('rail').textContent) as Rail;
};

describe('The Calendar module in the rail', () => {
  it('Scenario: The manager’s rail — Calendar before Today with the item Bookings list at /bookings/list', () => {
    const rail = railOf(BOOKING_PEOPLE.hnin);
    expect(rail.keys.slice(0, 2)).toStrictEqual(['calendar', 'today']);
    expect(rail.calendar).toStrictEqual({
      label: 'Calendar',
      href: '/bookings/list',
      items: [{ key: 'bookings-list', label: 'Bookings list', href: '/bookings/list' }],
    });
  });

  it('is named in Myanmar and shown to a holder of booking.view alone (Ko Aung)', () => {
    const rail = railOf(BOOKING_PEOPLE.aung, 'my');
    expect(rail.calendar?.label).toBe('ပြက္ခဒိန်');
    expect(rail.calendar?.items[0]?.label).toBe('Booking စာရင်း');
  });

  it('Scenario: No booking code — no Calendar module', () => {
    expect(railOf(meOf({ grants: [] })).calendar).toBeNull();
  });

  it('marks the item active by the path prefix /bookings/list, and leaves /bookings/<id> to Bookings', () => {
    pathname.current = '/bookings/list';
    expect(railOf(BOOKING_PEOPLE.hnin)).toMatchObject({
      activeKey: 'calendar',
      activeItemKey: 'bookings-list',
    });
    cleanup();
    pathname.current = '/bookings/0199b2a4-6c00-7000-8000-000000000001';
    expect(railOf(BOOKING_PEOPLE.hnin)).toMatchObject({
      activeKey: 'bookings',
      activeItemKey: null,
    });
  });
});

describe('The More screen', () => {
  it('Scenario: The barber’s More screen — the Calendar group lists Bookings list', async () => {
    renderPos(<MoreScreen />, { me: BOOKING_PEOPLE.aung });
    const group = await screen.findByTestId('more-calendar');
    expect(group.querySelector('h2')?.textContent).toBe('Calendar');
    const link = screen.getByTestId('more-calendar-bookings-list');
    expect(link.textContent).toBe('Bookings list');
    expect(link.getAttribute('href')).toBe('/bookings/list');
  });

  it('Scenario: No booking code — the group is not there', async () => {
    renderPos(<MoreScreen />, { me: meOf({ grants: [] }) });
    await screen.findByTestId('more');
    expect(screen.queryByTestId('more-calendar')).toBeNull();
  });
});
