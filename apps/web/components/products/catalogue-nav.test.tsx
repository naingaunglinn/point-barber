// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { ADJUSTMENT_REASON_PEOPLE } from '../../test/adjustment-reason-fixtures';
import { PEOPLE } from '../../test/catalogue-fixtures';
import { routeFetch } from '../../test/pos-render';
import { json, renderStaff } from '../../test/render';

// add-product-catalogue task 7.1 — spec "The Stock menu and the adjustment-reasons entry follow the grants"
// (AD-NAV-02 · AD-NAV-03 · AD-PERM-02 · AD-STATE-04). The Settings entry came with its screen (task 8.2).
const path = vi.hoisted(() => ({ current: '/stock/products' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => path.current,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('../../lib/session/navigate', () => ({ navigation: { assign: vi.fn(), open: vi.fn() } }));
const { SessionLayer } = await import('../../lib/session/session-layer');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');
const { ProductsScreen } = await import('../../app/staff/(authed)/stock/products/products-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  path.current = '/stock/products';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

function render(me: MeResponse, screenElement: React.ReactElement) {
  routeFetch(fetchMock, {
    'GET /api/v1/me': json(200, me),
    'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
  });
  return renderStaff(<SessionLayer locale="en">{screenElement}</SessionLayer>);
}

const railLinks = () =>
  [...document.querySelectorAll('[data-slot="rail"] a')].map((a) => a.getAttribute('href'));

describe('the Stock rail module and the More list', () => {
  it('Scenario: The Manager sees Stock — Products, Stock levels, Movements and Suppliers', async () => {
    render(PEOPLE.hnin, <MoreScreen />);
    const list = await screen.findByTestId('more-stock');
    expect(within(list).getByRole('heading', { name: 'Stock' })).toBeTruthy();
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toStrictEqual([
      '/stock/products',
      '/stock/levels',
      '/stock/movements',
      '/stock/counts',
      '/stock/suppliers',
    ]);
    // The module opens its first screen, and its screens are the sub-navigation.
    expect(railLinks()).toContain('/stock/products');
    const module = document.querySelector('[data-slot="rail"] a[href="/stock/products"]');
    expect(module?.getAttribute('aria-current')).toBe('page');
    const subNav = document.querySelector('[data-slot="sub-nav"]') as HTMLElement;
    expect(
      within(subNav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toStrictEqual(['Products', 'Stock levels', 'Movements', 'Stock counts', 'Suppliers']);
    // The manager has no stock-adjustment-reason code: Settings lists no such entry.
    expect(screen.queryByTestId('more-settings-stock_adjustment_reasons')).toBeNull();
  });

  it('Scenario: The barber sees no Products and no Suppliers in More, and the address is the 403 page', async () => {
    const { unmount } = render(PEOPLE.aung, <MoreScreen />);
    const list = await screen.findByTestId('more-stock');
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toStrictEqual(['/stock/levels', '/stock/movements', '/stock/counts', '/stock/usage']);
    unmount();
    render(PEOPLE.aung, <ProductsScreen />);
    await screen.findByTestId('refused-page');
    expect(fetchMock.mock.calls.map(([url]) => String(url))).not.toContain('/api/v1/products');
  });

  it('Scenario: A holder of a reason code sees Stock adjustment reasons in Settings; a branch-scope viewer too', async () => {
    for (const me of [ADJUSTMENT_REASON_PEOPLE.kyawZin, ADJUSTMENT_REASON_PEOPLE.viewer]) {
      const { unmount } = render(me, <MoreScreen />);
      const entry = await screen.findByTestId('more-settings-stock_adjustment_reasons');
      expect(entry.textContent).toContain('Stock adjustment reasons');
      expect(entry.closest('a')?.getAttribute('href') ?? entry.getAttribute('href')).toBe(
        '/settings/stock-adjustment-reasons',
      );
      unmount();
    }
  });

  it('a user with no stock, product or supplier code sees no Stock heading at all', async () => {
    render({ ...PEOPLE.aung, grants: [] }, <MoreScreen />);
    await screen.findByTestId('more-name');
    expect(screen.queryByTestId('more-stock')).toBeNull();
  });
});
