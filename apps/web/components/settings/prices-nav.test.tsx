// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { PRICE_PEOPLE } from '../../test/price-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-service-prices task 8.1 — spec "A barber sees no price menu" (AD-NAV-02 · AD-PERM-03 · owner SP7): the
// rail's Settings module carries Prices for a holder of a price code (U Kyaw Zin, Ma Hnin, Ko Zaw), not for
// Ko Aung.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { useStaffRail } = await import('../pos/StaffBottomNav');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => vi.unstubAllGlobals());

function RailProbe() {
  const settings = useStaffRail().nav.find((module) => module.key === 'settings');
  return (
    <output data-testid="rail">
      {JSON.stringify(settings?.items?.map((item) => [item.key, item.label, item.href]) ?? [])}
    </output>
  );
}
const settingsOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const items = JSON.parse(screen.getByTestId('rail').textContent) as string[][];
  unmount();
  return items;
};

describe('add-service-prices · Settings › Prices is listed only for price holders', () => {
  it('Scenario: The admin and the managers see the entry', () => {
    for (const me of [PRICE_PEOPLE.kyawZin, PRICE_PEOPLE.hnin, PRICE_PEOPLE.zaw]) {
      expect(settingsOf(me)).toContainEqual(['prices', 'Prices', '/settings/prices']);
    }
  });

  it('Scenario: A barber sees no price menu', () => {
    expect(settingsOf(PRICE_PEOPLE.aung).map(([key]) => key)).not.toContain('prices');
  });
});
