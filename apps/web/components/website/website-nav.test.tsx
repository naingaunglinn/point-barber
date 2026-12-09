// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type MeResponse, ScopeType } from '@point/shared';

import { routeFetch } from '../../test/pos-render';
import { json, renderStaff } from '../../test/render';
import { BRANCH_IDS } from '../../test/branch-fixtures';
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
    ['U Kyaw Zin', kyawZin, ['/home', '/today', '/bookings', '/website', '/settings/branches']],
    ['Ma Hnin', maHnin, ['/home', '/today', '/bookings', '/website', '/settings/branches']],
    ['a website reader', reader, ['/home', '/today', '/bookings', '/website']],
  ])(
    'Scenario: %s — Website is in the rail after Today (Home first — DS1), and in More',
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
      expect(within(list).getByTestId('more-website-team').getAttribute('href')).toBe(
        '/website/team',
      );
      expect(within(list).getByTestId('more-website-qr').getAttribute('href')).toBe('/website/qr');
      expect(within(list).queryByTestId('more-website-services')).toBeNull();
      expect(within(list).queryByTestId('more-website-company')).toBeNull();
      expect(railLinks()).toStrictEqual(rail);
      const module = document.querySelector('[data-slot="rail"] a[href="/website"]');
      expect(module?.getAttribute('aria-current')).toBe('page');
      expect(within(module as HTMLElement).getByText('Website')).toBeTruthy();
      const subNav = document.querySelector('[data-slot="sub-nav"]') as HTMLElement;
      expect(
        within(subNav)
          .getAllByRole('link')
          .map((link) => link.textContent),
      ).toStrictEqual(['Overview', 'Branches', 'Team public profiles', 'Booking QR codes']);
    },
  );

  it('Scenario: The barber — no Website in the rail or in More', async () => {
    render(koAung(), <MoreScreen />);
    await screen.findByTestId('more-name');
    expect(screen.queryByTestId('more-website')).toBeNull();
    expect(railLinks()).toStrictEqual(['/home', '/today', '/bookings']);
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

describe("Company info and Services on the website follow their owners' codes", () => {
  const at = (code: string) => ({
    code,
    scope_type: ScopeType.BRANCHES,
    branch_ids: [BRANCH_IDS.B3],
  });
  const links = () => {
    const subNav = document.querySelector('[data-slot="sub-nav"]') as HTMLElement;
    return within(subNav)
      .getAllByRole('link')
      .map((link) => link.textContent);
  };

  it('Scenario: company.view alone — Website appears with Company info only', async () => {
    path.current = '/website/company';
    render({ ...koAung(), grants: [at('company.view')] }, <MoreScreen />);
    await screen.findByTestId('more-website');
    expect(links()).toStrictEqual(['Company info']);
    expect(screen.queryByTestId('more-website-overview')).toBeNull();
  });

  it('service.view alone — Website appears with Services on the website only', async () => {
    path.current = '/website/services';
    render({ ...koAung(), grants: [at('service.view')] }, <MoreScreen />);
    await screen.findByTestId('more-website');
    expect(links()).toStrictEqual(['Services on the website']);
  });

  it('the admin with every code sees the six sections in the order of AD-WEB-02', async () => {
    render(
      {
        ...kyawZin(),
        grants: [
          ...kyawZin().grants,
          { code: 'company.view', scope_type: ScopeType.COMPANY, branch_ids: [] },
          { code: 'service.view', scope_type: ScopeType.COMPANY, branch_ids: [] },
        ],
      },
      <MoreScreen />,
    );
    await screen.findByTestId('more-website');
    expect(links()).toStrictEqual([
      'Overview',
      'Branches',
      'Team public profiles',
      'Services on the website',
      'Company info',
      'Booking QR codes',
    ]);
  });

  it('a path below /website/team marks the Team section', async () => {
    path.current = '/website/team';
    render(kyawZin(), <MoreScreen />);
    await screen.findByTestId('more-website');
    const subNav = document.querySelector('[data-slot="sub-nav"]') as HTMLElement;
    expect(
      within(subNav)
        .getByRole('link', { name: 'Team public profiles' })
        .getAttribute('aria-current'),
    ).toBe('page');
  });
});
