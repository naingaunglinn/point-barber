// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { COMMISSION_PEOPLE } from '../../test/commission-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-commission-plans task 5.2 — "The Money menu shows Commission plans only to a holder of a commission code
// at company scope" (AD-NAV-02 · AD-NAV-03 · AD-PERM-02 · P5-RULE-01 · design D9): the rail module Money and
// the More screen carry Commission plans for a company-scope holder; Ma Hnin, Ko Aung and Ko Zaw's
// branch-scope role find neither the module nor the item.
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
afterEach(() => vi.unstubAllGlobals());

function RailProbe() {
  const rail = useStaffRail();
  const money = rail.nav.find((module) => module.key === 'money');
  return (
    <output data-testid="rail">
      {JSON.stringify({
        money:
          money === undefined ? null : [money.label, money.items?.map((i) => [i.label, i.href])],
        active: [rail.activeKey, rail.activeItemKey],
      })}
    </output>
  );
}
const railOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const rail = JSON.parse(screen.getByTestId('rail').textContent) as {
    money: unknown;
    active: unknown;
  };
  unmount();
  return rail;
};

describe('add-commission-plans · Money › Commission plans is shown only at company scope', () => {
  it('Scenario: U Kyaw Zin — the rail module Money with Commission plans, and More', () => {
    expect(railOf(COMMISSION_PEOPLE.kyawZin).money).toStrictEqual([
      'Money',
      [['Commission plans', '/finance/commission-plans']],
    ]);
    renderPos(<MoreScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    const link = screen.getByTestId('more-money-commission_plans');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
      'Commission plans',
      '/finance/commission-plans',
    ]);
  });

  it('Scenario: any one commission code at company scope is enough (commission.view)', () => {
    expect(railOf(COMMISSION_PEOPLE.viewer).money).not.toBeNull();
  });

  it('Scenario: Ma Hnin, Ko Aung and Ko Zaw at B1 see no module and no item — rail and More', () => {
    for (const me of [COMMISSION_PEOPLE.hnin, COMMISSION_PEOPLE.aung, COMMISSION_PEOPLE.zaw]) {
      expect(railOf(me).money).toBeNull();
      const { unmount } = renderPos(<MoreScreen />, { me });
      expect(screen.queryByTestId('more-money')).toBeNull();
      expect(screen.queryByTestId('more-money-commission_plans')).toBeNull();
      unmount();
    }
  });

  it('keeps Money highlighted, with Commission plans active, on the list, a form and a plan page', () => {
    for (const path of [
      '/finance/commission-plans',
      '/finance/commission-plans/new',
      '/finance/commission-plans/0199a3f2-0000-7000-8c01-000000000001',
    ]) {
      pathname.current = path;
      expect(railOf(COMMISSION_PEOPLE.kyawZin).active).toStrictEqual(['money', 'commission_plans']);
    }
  });
});
