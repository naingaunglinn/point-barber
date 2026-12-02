// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { routeFetch } from '../../test/pos-render';
import { json, renderStaff } from '../../test/render';
import { koAung, kyawZin, maHnin, overviewOf, reader } from '../../test/website-fixtures';

// add-website-management task 7.1 — spec "The Website menu shows each section to whoever may open it"
// (AD-NAV-02 · AD-WEB-02 · P8-RULE-11 · AD-PERM-02 · owner WM1 ★): the rail's Website module after Today and
// before Settings, from 768 px, with its sections as the sub-navigation; on a phone the Website list of
// the More screen. Hidden, never disabled: a user with no website code sees neither, and `/website` is the
// 403 page for them. The signed-in area as the session layer frames it.
const path = vi.hoisted(() => ({ current: '/website' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => path.current,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../lib/session/navigate', () => ({ navigation: { assign: vi.fn(), open: vi.fn() } }));
const { SessionLayer } = await import('../../lib/session/session-layer');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');
const { OverviewScreen } = await import('../../app/staff/(authed)/website/overview-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  path.current = '/website';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function render(me: MeResponse, screenElement: React.ReactElement) {
  routeFetch(fetchMock, {
    'GET /api/v1/me': json(200, me),
    'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
    'GET /api/v1/website': json(200, overviewOf()),
  });
  return renderStaff(<SessionLayer locale="en">{screenElement}</SessionLayer>);
}

const railLinks = () =>
  [...document.querySelectorAll('[data-slot="rail"] a')].map((a) => a.getAttribute('href'));

describe('the Website rail module and the More list', () => {
  // The admin and the manager also hold `branch.view`, so Settings › Branches follows Website in the rail.
  it.each([
    ['U Kyaw Zin', kyawZin, ['/today', '/website', '/settings/branches']],
    ['Ma Hnin', maHnin, ['/today', '/website', '/settings/branches']],
    ['a website reader', reader, ['/today', '/website']],
  ])(
    'Scenario: %s — Website is in the rail between Today and Settings, and in More',
    async (_who, me, rail) => {
      render(me(), <MoreScreen />);
      const list = await screen.findByTestId('more-website');
      expect(within(list).getByRole('heading', { name: 'Website' })).toBeTruthy();
      expect(within(list).getByTestId('more-website-overview').getAttribute('href')).toBe(
        '/website',
      );
      expect(within(list).getByTestId('more-website-branches').getAttribute('href')).toBe(
        '/website/branches',
      );
      expect(railLinks()).toStrictEqual(rail);
      const module = document.querySelector('[data-slot="rail"] a[href="/website"]');
      expect(module?.getAttribute('aria-current')).toBe('page');
      expect(within(module as HTMLElement).getByText('Website')).toBeTruthy();
      const subNav = document.querySelector('[data-slot="sub-nav"]') as HTMLElement;
      expect(
        within(subNav)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toStrictEqual(['Overview', 'Branches']);
    },
  );

  it('Scenario: The barber — no Website in the rail or in More', async () => {
    render(koAung(), <MoreScreen />);
    await screen.findByTestId('more-name');
    expect(screen.queryByTestId('more-website')).toBeNull();
    expect(railLinks()).toStrictEqual(['/today']);
  });

  it('a path below /website/branches marks the Branches section, not the Overview', async () => {
    path.current = '/website/branches/0199a3f2-0000-7000-8001-0000000000b3';
    render(kyawZin(), <MoreScreen />);
    await screen.findByTestId('more-website');
    const subNav = document.querySelector('[data-slot="sub-nav"]') as HTMLElement;
    expect(
      within(subNav).getByRole('link', { name: 'Branches' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(
      within(subNav).getByRole('link', { name: 'Overview' }).getAttribute('aria-current'),
    ).toBe(null);
  });

  it('Scenario: The barber opens /website — the 403 page, and no website request is made', async () => {
    render(koAung(), <OverviewScreen />);
    await screen.findByTestId('refused-page');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/v1/website');
  });
});
