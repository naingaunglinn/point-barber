// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScopeType } from '@point/shared';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { AUNG_ME, B3, HNIN_ME, THIDA_ME } from '../../test/fixtures/calendar';

// add-booking-calendar task 6.2 — "Calendar menu entry and address" (AD-NAV-01 / 02 / 03 · owner CAL-3 ★ · design D7): the
// rail's Calendar module before Today for a holder of any `booking.*` code, the More entry, and bottom-navigation item
// 2 for a `booking.create` holder; Ma Thida (no role) sees none of them.
const pathname = vi.hoisted(() => ({ current: '/today' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => pathname.current,
  useSearchParams: () => new URLSearchParams(),
}));
const { StaffBottomNav, useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  pathname.current = '/today';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => vi.unstubAllGlobals());

/** Ma Hnin as the Manager seed has it: the booking codes and the customer codes. */
const HNIN_WITH_CUSTOMERS = {
  ...HNIN_ME,
  grants: [
    ...HNIN_ME.grants,
    { code: 'customer.view', scope_type: ScopeType.BRANCHES, branch_ids: [B3] },
  ],
};

function RailProbe() {
  const rail = useStaffRail();
  return (
    <output data-testid="rail">
      {JSON.stringify({
        modules: rail.nav.map((module) => ({
          key: module.key,
          label: module.label,
          href: module.href,
        })),
        activeKey: rail.activeKey ?? null,
      })}
    </output>
  );
}

const railOf = (me: typeof HNIN_ME, locale: 'en' | 'my' = 'en') => {
  renderPos(<RailProbe />, { me, locale });
  return JSON.parse(screen.getByTestId('rail').textContent) as {
    modules: { key: string; label: string; href: string }[];
    activeKey: string | null;
  };
};

describe('Calendar in the rail (useStaffRail)', () => {
  it.each([
    ['Ma Hnin', HNIN_ME],
    ['Ko Aung', AUNG_ME],
  ])(
    'Scenario: Ma Hnin opens the calendar on her laptop — %s: Calendar before Today',
    (_name, me) => {
      const rail = railOf(me);
      expect(rail.modules.map((module) => module.key)).toStrictEqual([
        'calendar',
        'today',
        'bookings',
      ]);
      expect(rail.modules[0]).toStrictEqual({
        key: 'calendar',
        label: 'Calendar',
        href: '/calendar',
      });
    },
  );

  it('is active on /calendar and below, and named in Myanmar', () => {
    pathname.current = '/calendar';
    const rail = railOf(HNIN_ME, 'my');
    expect(rail.activeKey).toBe('calendar');
    expect(rail.modules[0]?.label).not.toBe('Calendar');
  });

  it('Scenario: Who has the entry on a phone — Ma Thida has no Calendar module', () => {
    expect(railOf(THIDA_ME).modules.map((module) => module.key)).toStrictEqual([
      'today',
      'bookings',
    ]);
  });
});

describe('Calendar in the bottom navigation', () => {
  it('is item 2 for Ma Hnin (booking.create): Today, Calendar, ＋ Start, Customers, More', async () => {
    renderPos(<StaffBottomNav />, { me: HNIN_WITH_CUSTOMERS });
    const nav = await screen.findByRole('navigation');
    const labelled = [...nav.querySelectorAll('li')].map((item) => item.textContent?.trim());
    expect(labelled).toStrictEqual(['Today', 'Calendar', 'Start', 'Customers', 'More']);
    expect(screen.getByTestId('nav-calendar').getAttribute('href')).toBe('/calendar');
  });

  it('marks Calendar current on /calendar', async () => {
    pathname.current = '/calendar';
    renderPos(<StaffBottomNav />, { me: HNIN_WITH_CUSTOMERS });
    expect((await screen.findByTestId('nav-calendar')).getAttribute('aria-current')).toBe('page');
  });

  it('Scenario: Ko Aung (booking.view only) has no Calendar item', async () => {
    renderPos(<StaffBottomNav />, { me: AUNG_ME });
    await screen.findByRole('link', { name: 'More' });
    expect(screen.queryByTestId('nav-calendar')).toBeNull();
  });

  it('Scenario: Ma Thida has no Calendar item', async () => {
    renderPos(<StaffBottomNav />, { me: THIDA_ME });
    await screen.findByRole('link', { name: 'More' });
    expect(screen.queryByTestId('nav-calendar')).toBeNull();
  });
});

describe('Calendar on the More screen', () => {
  it.each([
    ['Ko Aung', AUNG_ME],
    ['Ma Hnin', HNIN_ME],
  ])('has the entry for %s, opening /calendar', (_name, me) => {
    renderPos(<MoreScreen />, { me });
    expect(screen.getByTestId('more-calendar').getAttribute('href')).toBe('/calendar');
  });

  it('has no entry for Ma Thida', () => {
    renderPos(<MoreScreen />, { me: THIDA_ME });
    expect(screen.queryByTestId('more-calendar')).toBeNull();
  });
});
