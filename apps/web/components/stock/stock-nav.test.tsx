// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { PEOPLE } from '../../test/catalogue-fixtures';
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

  // add-product-catalogue task 7.1 — spec "The Stock menu and the adjustment-reasons entry follow the grants"
  // (AD-NAV-02 · AD-NAV-03 · AD-PERM-02): *Products* for any `product.*` code and *Suppliers* for any
  // `supplier.*` code, in the order of AD-NAV-02 (Products, Stock levels, Suppliers); hidden — never
  // disabled — otherwise.
  it('Scenario: The Manager sees Stock — Products, Stock levels and Suppliers in menu order', () => {
    renderPos(<Screens />, { me: PEOPLE.hnin });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
      'Products /stock/products',
      'Stock levels /stock/levels',
      'Suppliers /stock/suppliers',
    ]);
  });

  it('Scenario: U Kyaw Zin sees the same three screens', () => {
    renderPos(<Screens />, { me: PEOPLE.kyawZin });
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('Scenario: The barber sees no Products and no Suppliers (a stock code keeps his Stock levels)', () => {
    renderPos(<Screens />, { me: PEOPLE.aung });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
      'Stock levels /stock/levels',
    ]);
  });

  it('a user with only product.view sees Products and nothing else; only supplier.view, Suppliers', () => {
    renderPos(<Screens />, { me: VIEWER });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
      'Products /stock/products',
    ]);
  });

  it('the screen of a path: the most specific address wins, other paths belong to none', () => {
    const screens = [
      { key: 'products', label: 'Products', href: '/stock/products' },
      { key: 'levels', label: 'Stock levels', href: '/stock/levels' },
    ] as const;
    expect(stockScreenOf(screens, '/stock/levels')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/products/new')?.key).toBe('products');
    expect(stockScreenOf(screens, '/stock/levels/anything')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/purchases')).toBeUndefined();
    expect(stockScreenOf(screens, '/today')).toBeUndefined();
  });
});
