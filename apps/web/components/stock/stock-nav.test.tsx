// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { AUNG as BARBER, HNIN as MANAGER, POSTER } from '../../test/purchase-fixtures';
import { AUNG, HNIN, VIEWER } from '../../test/stock-fixtures';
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

  // add-purchases task 7.1 — spec "The purchases list screen" (AD-NAV-02 · AD-PERM-02): *Purchases* for a holder
  // of any `purchase.*` code, after *Stock levels*, and on its own for a user with no stock code.
  it('Scenario: The manager’s Stock menu lists Purchases after Stock levels', () => {
    renderPos(<Screens />, { me: { ...HNIN, grants: [...HNIN.grants, ...MANAGER.grants] } });
    const items = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(items).toEqual(['Stock levels /stock/levels', 'Purchases /stock/purchases']);
  });

  it('Scenario: A poster with no stock code sees Purchases alone', () => {
    renderPos(<Screens />, { me: POSTER });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Purchases /stock/purchases',
    ]);
  });

  it('Scenario: No menu for a barber — Ko Aung has no purchase code', () => {
    renderPos(<Screens />, { me: BARBER });
    expect(screen.queryByText(/Purchases/)).toBeNull();
  });

  it('the screen of a path: the most specific address wins, other paths belong to none', () => {
    const screens = [{ key: 'levels', label: 'Stock levels', href: '/stock/levels' }] as const;
    expect(stockScreenOf(screens, '/stock/levels')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/levels/anything')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/purchases')).toBeUndefined();
    expect(stockScreenOf(screens, '/today')).toBeUndefined();
    const both = [
      ...screens,
      { key: 'purchases', label: 'Purchases', href: '/stock/purchases' },
    ] as const;
    expect(stockScreenOf(both, '/stock/purchases/new')?.key).toBe('purchases');
  });
});
