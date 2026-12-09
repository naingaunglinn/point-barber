// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { visitOf } from '../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-receipts-list-lookup task 4.1 (owner RL4) — Sales › Receipts in the navigation: the rail's first module
// keeps its key `today`, is named "Sales", keeps the open-visits badge and has the sub-navigation Today ·
// Receipts (active on `/today` and `/receipts*`); on a phone More has a "Sales" section with Receipts above
// Settings, for every staff member; the bottom navigation is unchanged.
const path = vi.hoisted(() => ({ current: '/today' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => path.current,
  useSearchParams: () => new URLSearchParams(),
}));
const { StaffBottomNav, useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const OPEN = 'GET /api/v1/me/visits?status=1&status=2';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  path.current = '/today';
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { [OPEN]: json(200, { items: [visitOf()] }) });
});
afterEach(() => vi.unstubAllGlobals());

function RailProbe() {
  const { nav, activeKey, activeItemKey } = useStaffRail();
  const first = nav.find((module) => module.key === 'today');
  return (
    <output data-testid="rail">
      {JSON.stringify({
        key: first?.key,
        label: first?.label,
        href: first?.href,
        badge: first?.badge,
        items: first?.items?.map((item) => [item.key, item.label, item.href]),
        activeKey,
        activeItemKey,
      })}
    </output>
  );
}
const rail = async () =>
  JSON.parse((await screen.findByTestId('rail')).textContent) as Record<string, unknown>;

describe('the rail (useStaffRail)', () => {
  it('Scenario: The rail on a laptop — the Sales module, its sub-navigation Today then Receipts', async () => {
    renderPos(<RailProbe />);
    await screen.findByTestId('rail');
    await vi.waitFor(async () => expect((await rail()).badge).toBe(1));
    expect(await rail()).toMatchObject({
      key: 'today',
      label: 'Sales',
      href: '/today',
      items: [
        ['today', 'Today', '/today'],
        ['receipts', 'Receipts', '/receipts'],
      ],
      activeKey: 'today',
      activeItemKey: 'today',
    });
  });

  it.each(['/receipts', '/receipts/sale/0199a3f2-0000-7000-8006-000000000001'])(
    '%s keeps the Sales module active with Receipts as its screen',
    async (pathname) => {
      path.current = pathname;
      renderPos(<RailProbe />);
      expect(await rail()).toMatchObject({ activeKey: 'today', activeItemKey: 'receipts' });
    },
  );

  it('Myanmar names the module with the Sales group word', async () => {
    renderPos(<RailProbe />, { locale: 'my' });
    expect(await rail()).toMatchObject({ label: 'အရောင်း' });
  });
});

describe('More (phone)', () => {
  it('Scenario: Ko Min taps More → Sales → Receipts — the link, above Settings', async () => {
    renderPos(<MoreScreen />);
    const link = screen.getByTestId('more-sales-receipts');
    expect(link.getAttribute('href')).toBe('/receipts');
    expect(link.textContent).toBe('Receipts');
    expect(screen.getByTestId('more-sales').querySelector('h2')?.textContent).toBe('Sales');
    // Sales comes before Settings in the page.
    const sections = [...screen.getByTestId('more').querySelectorAll('nav')].map((nav) =>
      nav.getAttribute('data-testid'),
    );
    expect(sections.indexOf('more-sales')).toBe(0);
  });
});

describe('the bottom navigation is unchanged', () => {
  it('Today · Bookings · ＋ Start · More, no Receipts tab', async () => {
    renderPos(<StaffBottomNav />);
    const links = await screen.findAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toStrictEqual([
      '/today',
      '/bookings',
      '/more',
    ]);
    expect(screen.queryByRole('link', { name: /Receipts|Sales/ })).toBeNull();
  });
});
