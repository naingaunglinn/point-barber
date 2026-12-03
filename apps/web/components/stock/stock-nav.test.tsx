// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { AUNG, HNIN, VIEWER } from '../../test/stock-fixtures';
import { HNIN_TRANSFERS, ZAW } from '../../test/transfer-fixtures';
const { stockScreenOf, useStockScreens } = await import('./stock-nav');

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => new URLSearchParams(),
}));

// add-stock-levels-usage task 6.1 — spec "The Stock menu gains Stock levels, Movements and Usage" (AD-NAV-02 ·
// AD-PERM-02): *Stock levels* with any `stock.*` code, read-only for a barber with only `stock.usage`; a user
// with no stock code sees no Stock menu. (*Movements* and *Usage* come with part B2, where their screens exist.)
function Screens() {
  return (
    <ul>
      {useStockScreens().map((screen) => (
        <li key={screen.key}>{`${screen.label} ${screen.href}`}</li>
      ))}
    </ul>
  );
}

describe('the Stock menu', () => {
  it('Scenario: The barber’s Stock menu lists Stock levels', () => {
    renderPos(<Screens />, { me: AUNG });
    expect(screen.getByText('Stock levels /stock/levels')).toBeTruthy();
  });

  it('Scenario: The manager’s Stock menu lists Stock levels', () => {
    renderPos(<Screens />, { me: HNIN });
    expect(screen.getByText('Stock levels /stock/levels')).toBeTruthy();
  });

  it('Scenario: No stock code — the menu is empty', () => {
    renderPos(<Screens />, { me: VIEWER });
    expect(screen.queryByText(/Stock levels/)).toBeNull();
  });

  // add-stock-transfers task 6.1 — spec "The transfers screens" (AD-NAV-02 · AD-PERM-02): *Transfers* is listed for a
  // holder of any `transfer.*` code, after *Stock levels*; a user with transfer codes only still has the Stock menu.
  it('Scenario: A transfer holder’s Stock menu lists Transfers after Stock levels', () => {
    renderPos(<Screens />, { me: HNIN_TRANSFERS });
    expect(screen.getByText('Transfers /stock/transfers')).toBeTruthy();
    expect(screen.queryByText(/Stock levels/)).toBeNull();
  });

  it('Scenario: Stock codes and transfer codes together list them in the AD-NAV-02 order, levels first', () => {
    const me = { ...HNIN, grants: [...HNIN.grants, ...ZAW.grants] };
    renderPos(<Screens />, { me });
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toStrictEqual([
      'Stock levels /stock/levels',
      'Transfers /stock/transfers',
      'Stock counts /stock/counts',
    ]);
  });

  it('Scenario: No transfer code — no Transfers item', () => {
    renderPos(<Screens />, { me: AUNG });
    expect(screen.queryByText(/Transfers/)).toBeNull();
  });

  // add-stock-counts task 6.1 — spec "The Stock counts screen lists the counts and starts one" (AD-NAV-02 ·
  // AD-PERM-02): *Stock counts* is listed for a holder of any `stock.*` code, after *Transfers*.
  it('Scenario: The barber, who reads a blind count, has Stock counts too', () => {
    renderPos(<Screens />, { me: AUNG });
    expect(screen.getByText('Stock counts /stock/counts')).toBeTruthy();
  });

  it('Scenario: No stock code — no Stock counts item', () => {
    renderPos(<Screens />, { me: VIEWER });
    expect(screen.queryByText(/Stock counts/)).toBeNull();
  });

  it('the screen of a path: the most specific address wins, other paths belong to none', () => {
    const screens = [{ key: 'levels', label: 'Stock levels', href: '/stock/levels' }] as const;
    expect(stockScreenOf(screens, '/stock/levels')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/levels/anything')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/purchases')).toBeUndefined();
    const both = [
      ...screens,
      { key: 'transfers', label: 'Transfers', href: '/stock/transfers' },
    ] as const;
    expect(stockScreenOf(both, '/stock/transfers/new')?.key).toBe('transfers');
    expect(stockScreenOf(screens, '/today')).toBeUndefined();
    const withCounts = [
      ...both,
      { key: 'counts', label: 'Stock counts', href: '/stock/counts' },
    ] as const;
    expect(stockScreenOf(withCounts, '/stock/counts/0199a3f2')?.key).toBe('counts');
  });
});
