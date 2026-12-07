// @vitest-environment jsdom
import { cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import { PRICE_PEOPLE } from '../../../../../test/price-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { SERVICES } from '../../../../../test/service-fixtures';
import { mockViewport } from '../../../../../test/viewport';

// add-service-prices task 8.1 — spec "The price page opens from the service form and from Settings › Prices"
// (owner SP7 · AD-NAV-02 · AD-PERM-02 / 04 · AD-STATE-04): the branch chip offers the branches the caller's
// price code covers and the list shows the services sold there; a barber gets the 403 page.
const search = vi.hoisted(() => ({ current: new URLSearchParams() }));
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/prices',
  useSearchParams: () => search.current,
}));
const { PricesScreen } = await import('./prices-screen');

const { branches } = FIXTURE_IDS;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  search.current = new URLSearchParams();
  vi.stubGlobal('fetch', fetchMock);
  mockViewport(1280);
});
afterEach(() => {
  // Unmount first: `useMinWidth` calls `window.matchMedia` again in every passive effect, and a render of the
  // last test still pending here must not meet the stub already removed (CI: "matchMedia is not a function").
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const list = (branch: string, items: readonly object[]) => ({
  [`GET /api/v1/services?limit=25&status=1&branch_id=${branch}`]: json(200, {
    items,
    next_cursor: null,
    total: null,
  }),
});
const names = () => screen.queryAllByTestId(/^price-row-/).map((cell) => cell.textContent);

describe('Settings › Prices (task 8.1)', () => {
  it('Scenario: A manager’s list — Ma Hnin sees the branch chip B3 only and the services sold there', async () => {
    routeFetch(fetchMock, list(branches.B3, [SERVICES.haircut, SERVICES.shave, SERVICES.hairWash]));
    renderPos(<PricesScreen />, { me: PRICE_PEOPLE.hnin, branchId: branches.B3 });
    await waitFor(() => expect(names()).toEqual(['Haircut', 'Shave', 'Hair wash']));
    expect(
      screen
        .getAllByRole('radio', { name: /Point/ })
        .map((radio) => radio.getAttribute('aria-label') ?? radio.textContent),
    ).toHaveLength(1);
    expect(screen.getByRole('radio', { name: 'Point 3.0' })).toBeTruthy();
  });

  it('a row opens the price page of that service for the branch shown', async () => {
    routeFetch(fetchMock, list(branches.B3, [SERVICES.haircut]));
    renderPos(<PricesScreen />, { me: PRICE_PEOPLE.hnin, branchId: branches.B3 });
    const link = await screen.findByTestId(`price-row-${SERVICES.haircut.id}`);
    expect(link.getAttribute('href')).toBe(
      `/settings/prices/${SERVICES.haircut.id}?branch=${branches.B3}`,
    );
  });

  it('Scenario: Another branch’s manager — Ko Zaw is offered Point 1.0 only', async () => {
    routeFetch(fetchMock, list(branches.B1, [SERVICES.haircut]));
    renderPos(<PricesScreen />, { me: PRICE_PEOPLE.zaw, branchId: branches.B1 });
    await screen.findByTestId(`price-row-${SERVICES.haircut.id}`);
    expect(screen.getByRole('radio', { name: 'Point 1.0' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: 'Point 3.0' })).toBeNull();
  });

  it('Scenario: A barber — Ko Aung gets the 403 page and no request is made', async () => {
    routeFetch(fetchMock, {});
    renderPos(<PricesScreen />, { me: PRICE_PEOPLE.aung });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/services'))).toHaveLength(
      0,
    );
  });

  it('an empty branch shows the empty state', async () => {
    routeFetch(fetchMock, list(branches.B3, []));
    renderPos(<PricesScreen />, { me: PRICE_PEOPLE.hnin, branchId: branches.B3 });
    expect(await screen.findByText('No service is sold at this branch.')).toBeTruthy();
  });
});
