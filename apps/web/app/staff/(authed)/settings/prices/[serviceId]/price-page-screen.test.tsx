// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import {
  GRID_B3_TODAY,
  HAIRCUT,
  PICKABLE_B3,
  PRICE_PEOPLE,
} from '../../../../../../test/price-fixtures';
import { renderPos, routeFetch } from '../../../../../../test/pos-render';
import { json } from '../../../../../../test/render';

// add-service-prices task 8.2 — the full page `/settings/prices/<id>`: the 403 page for a caller without a
// price code (AD-STATE-04) and the panel for a holder.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/settings/prices/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { PricePageScreen } = await import('./price-page-screen');

const { branches, services } = FIXTURE_IDS;
const SERVICE = `/api/v1/services/${services.HAIRCUT}`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('The price page (task 8.2)', () => {
  it('Scenario: A barber types the address — "You don\'t have access to this page" and no request', async () => {
    routeFetch(fetchMock, {});
    renderPos(<PricePageScreen serviceId={services.HAIRCUT} />, { me: PRICE_PEOPLE.aung });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/prices'))).toHaveLength(0);
  });

  it('a manager sees the service name and the grid', async () => {
    routeFetch(fetchMock, {
      [`GET ${SERVICE}`]: json(200, HAIRCUT),
      [`GET ${SERVICE}/prices?branch_id=${branches.B3}&location_type=1`]: json(200, GRID_B3_TODAY),
      [`GET /api/v1/employees/pickable?branch_id=${branches.B3}&date=2026-10-05`]: json(200, {
        items: PICKABLE_B3,
      }),
    });
    renderPos(<PricePageScreen serviceId={services.HAIRCUT} />, {
      me: PRICE_PEOPLE.hnin,
      branchId: branches.B3,
    });
    expect(await screen.findByTestId('price-grid-current')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Haircut' })).toBeTruthy();
  });
});
