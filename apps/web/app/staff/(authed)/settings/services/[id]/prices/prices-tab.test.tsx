// @vitest-environment jsdom
import { screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { ServicePageFrame } from '../../../../../../../components/services/ServicePageFrame';
import { meOf } from '../../../../../../../test/pos-fixtures';
import { renderPos, routeFetch } from '../../../../../../../test/pos-render';
import {
  B1,
  B2,
  B3,
  GRID_B3_TODAY,
  HAIRCUT,
  PICKABLE_B3,
} from '../../../../../../../test/price-fixtures';
import { json } from '../../../../../../../test/render';

// add-service-prices task 8.2 — the Prices tab on the service page `/settings/services/<id>` (spec "The price
// page opens from the service form and from Settings › Prices" · AD-SVC-02 · AD-STATE-04 · owner SP7): the tab
// link is shown only to a holder of a `price.*` code and sits between Branches and Website (Options is not on
// main yet); its page is the same `PricesPanel` as the full page; a caller without a price code who types the
// address sees the 403 page and no price request is made.
const path = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => path.current,
  useSearchParams: () => new URLSearchParams(),
}));
const { PricesTab } = await import('./prices-tab');

const { branches, services } = FIXTURE_IDS;
const SERVICE = `/api/v1/services/${services.HAIRCUT}`;
const grant = (code: string, scope_type: ScopeType, branch_ids: string[]) => ({
  code,
  scope_type,
  branch_ids,
});
const company = (code: string) => grant(code, ScopeType.COMPANY, []);
const atB3 = (code: string) => grant(code, ScopeType.BRANCHES, [branches.B3]);

/** U Kyaw Zin: the service codes and the price codes, company scope. */
const KYAW_ZIN = meOf({
  grants: ['service.view', 'service.update', 'price.view', 'price.update', 'price.delete'].map(
    company,
  ),
  branches_in_scope: [B1, B2, B3],
});
/** Ma Hnin without `price.view`: the service codes at B3 only. */
const HNIN_NO_PRICE = meOf({ grants: [atB3('service.view'), atB3('service.update')] });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  path.current = `/settings/services/${services.HAIRCUT}/prices`;
});
afterEach(() => vi.unstubAllGlobals());

const serve = () =>
  routeFetch(fetchMock, {
    [`GET ${SERVICE}`]: json(200, HAIRCUT),
    [`GET ${SERVICE}/prices?branch_id=${branches.B3}&location_type=1`]: json(200, GRID_B3_TODAY),
    [`GET /api/v1/employees/pickable?branch_id=${branches.B3}&date=2026-10-05`]: json(200, {
      items: PICKABLE_B3,
    }),
  });
const priceRequests = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes('/prices')).length;

describe('The Prices tab of the service page (task 8.2)', () => {
  it('U Kyaw Zin sees Details, Branches, Prices, Website, with Prices open and the grid under it', async () => {
    serve();
    renderPos(
      <ServicePageFrame id={services.HAIRCUT}>
        <PricesTab />
      </ServicePageFrame>,
      { me: KYAW_ZIN, branchId: branches.B3 },
    );
    const tabs = within(await screen.findByTestId('service-tabs')).getAllByRole('link');
    expect(tabs.map((link) => [link.textContent, link.getAttribute('href')])).toStrictEqual([
      ['Details', `/settings/services/${services.HAIRCUT}/details`],
      ['Branches', `/settings/services/${services.HAIRCUT}/branches`],
      ['Prices', `/settings/services/${services.HAIRCUT}/prices`],
      ['Website', `/settings/services/${services.HAIRCUT}/website`],
    ]);
    expect(tabs.map((link) => link.getAttribute('aria-current'))).toStrictEqual([
      null,
      null,
      'page',
      null,
    ]);
    expect(await screen.findByTestId('price-grid-current')).toBeTruthy();
  });

  it('Ma Hnin without price.view sees no Prices tab, and the address shows the 403 page with no price request', async () => {
    serve();
    renderPos(
      <ServicePageFrame id={services.HAIRCUT}>
        <PricesTab />
      </ServicePageFrame>,
      { me: HNIN_NO_PRICE, branchId: branches.B3 },
    );
    const tabs = within(await screen.findByTestId('service-tabs')).getAllByRole('link');
    expect(tabs.map((link) => link.textContent)).toStrictEqual(['Details', 'Branches', 'Website']);
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(priceRequests()).toBe(0);
  });
});
