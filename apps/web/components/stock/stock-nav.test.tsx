// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { PEOPLE } from '../../test/catalogue-fixtures';
import { AUNG as BARBER, HNIN as MANAGER, POSTER } from '../../test/purchase-fixtures';
import { AUNG, HNIN, VIEWER, WATCHER } from '../../test/stock-fixtures';
import { HNIN_TRANSFERS, ZAW } from '../../test/transfer-fixtures';
const { stockScreenOf, useStockScreens } = await import('./stock-nav');

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => new URLSearchParams(),
}));

// The Stock menu in the order of AD-NAV-02 (spec "The Stock menu gains Stock levels, Movements and Usage"):
// Products, Stock levels, Movements, Purchases, Transfers, Stock counts, Suppliers, Usage — each shown only when it
// exists and the user may open it (hidden, never disabled); a user with no code of any listed screen sees no Stock menu.
function Screens() {
  return (
    <ul>
      {useStockScreens().map((screen) => (
        <li key={screen.key}>{`${screen.label} ${screen.href}`}</li>
      ))}
    </ul>
  );
}

const lines = () => screen.getAllByRole('listitem').map((item) => item.textContent);

describe('the Stock menu', () => {
  // add-stock-levels-usage tasks 6.1 / 7.x — *Stock levels* and *Movements* with any `stock.*` code, *Usage* with
  // `stock.usage`, last.
  it('Scenario: The barber’s Stock menu — Stock levels, Movements, Stock counts and Usage', () => {
    renderPos(<Screens />, { me: AUNG });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Stock counts /stock/counts',
      'Usage /stock/usage',
    ]);
  });

  it('Scenario: The manager’s Stock menu lists Stock levels, Movements, Stock counts and Usage', () => {
    renderPos(<Screens />, { me: HNIN });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Stock counts /stock/counts',
      'Usage /stock/usage',
    ]);
  });

  it('a holder of `stock.view` only has no Usage', () => {
    renderPos(<Screens />, { me: WATCHER });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Stock counts /stock/counts',
    ]);
  });

  // add-purchases task 7.1 — spec "The purchases list screen" (AD-NAV-02 · AD-PERM-02): *Purchases* for a holder
  // of any `purchase.*` code, after *Movements* and before *Transfers*, and on its own for a user with no stock code.
  it('Scenario: The manager’s Stock menu lists Purchases after Movements, Usage last', () => {
    renderPos(<Screens />, { me: { ...HNIN, grants: [...HNIN.grants, ...MANAGER.grants] } });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Purchases /stock/purchases',
      'Stock counts /stock/counts',
      'Usage /stock/usage',
    ]);
  });

  it('Scenario: A poster with no stock code sees Purchases alone', () => {
    renderPos(<Screens />, { me: POSTER });
    expect(lines()).toStrictEqual(['Purchases /stock/purchases']);
  });

  it('Scenario: No Purchases for a barber — Ko Aung has no purchase code', () => {
    renderPos(<Screens />, { me: BARBER });
    expect(screen.queryByText(/Purchases/)).toBeNull();
  });

  // add-product-catalogue task 7.1 — *Products* for any `product.*` code and *Suppliers* for any `supplier.*` code;
  // hidden — never disabled — otherwise.
  it('Scenario: The Manager sees Stock — Products, Stock levels, Movements and Suppliers in menu order', () => {
    renderPos(<Screens />, { me: PEOPLE.hnin });
    expect(lines()).toStrictEqual([
      'Products /stock/products',
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Stock counts /stock/counts',
      'Suppliers /stock/suppliers',
    ]);
  });

  it('Scenario: The barber sees no Products and no Suppliers (a stock code keeps his stock screens)', () => {
    renderPos(<Screens />, { me: PEOPLE.aung });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Stock counts /stock/counts',
      'Usage /stock/usage',
    ]);
  });

  it('a user with only product.view sees Products and nothing else', () => {
    renderPos(<Screens />, { me: VIEWER });
    expect(lines()).toStrictEqual(['Products /stock/products']);
  });

  // add-stock-transfers task 6.1 — *Transfers* for any `transfer.*` code, after *Movements* and before *Suppliers*;
  // a user with transfer codes only still has the Stock menu.
  it('Scenario: A transfer holder’s Stock menu lists Transfers and no Stock levels', () => {
    renderPos(<Screens />, { me: HNIN_TRANSFERS });
    expect(screen.getByText('Transfers /stock/transfers')).toBeTruthy();
    expect(screen.queryByText(/Stock levels/)).toBeNull();
  });

  it('Scenario: Stock codes and transfer codes together list them in menu order, Usage last', () => {
    const me = { ...HNIN, grants: [...HNIN.grants, ...ZAW.grants] };
    renderPos(<Screens />, { me });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Transfers /stock/transfers',
      'Stock counts /stock/counts',
      'Usage /stock/usage',
    ]);
  });

  it('Scenario: Stock, purchase and transfer codes together list Purchases before Transfers, Usage last', () => {
    const me = { ...HNIN, grants: [...HNIN.grants, ...MANAGER.grants, ...ZAW.grants] };
    renderPos(<Screens />, { me });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Purchases /stock/purchases',
      'Transfers /stock/transfers',
      'Stock counts /stock/counts',
      'Usage /stock/usage',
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

  // add-stock-counts task 6.1 — AD-NAV-02 order, the one list: Products, Stock levels, (Movements,) Purchases,
  // Transfers, Stock counts, Suppliers, (Usage last — Movements and Usage come with add-stock-levels-usage B2).
  it('Scenario: A user holding every code sees the Stock menu in the order of AD-NAV-02', () => {
    const me = {
      ...PEOPLE.kyawZin,
      grants: [...PEOPLE.kyawZin.grants, ...MANAGER.grants, ...ZAW.grants],
    };
    renderPos(<Screens />, { me });
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toStrictEqual([
      'Products /stock/products',
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Purchases /stock/purchases',
      'Transfers /stock/transfers',
      'Stock counts /stock/counts',
      'Suppliers /stock/suppliers',
      'Usage /stock/usage',
    ]);
  });

  it('the screen of a path: the most specific address wins, other paths belong to none', () => {
    const screens = [
      { key: 'products', label: 'Products', href: '/stock/products' },
      { key: 'levels', label: 'Stock levels', href: '/stock/levels' },
      { key: 'movements', label: 'Movements', href: '/stock/movements' },
      { key: 'transfers', label: 'Transfers', href: '/stock/transfers' },
      { key: 'usage', label: 'Usage', href: '/stock/usage' },
    ] as const;
    expect(stockScreenOf(screens, '/stock/levels')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/levels/anything')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/products/new')?.key).toBe('products');
    expect(stockScreenOf(screens, '/stock/movements/0199a3f2')?.key).toBe('movements');
    expect(stockScreenOf(screens, '/stock/transfers/new')?.key).toBe('transfers');
    expect(stockScreenOf(screens, '/stock/usage')?.key).toBe('usage');
    expect(stockScreenOf(screens, '/stock/purchases')).toBeUndefined();
    expect(stockScreenOf(screens, '/today')).toBeUndefined();
    const withPurchases = [
      ...screens,
      { key: 'purchases', label: 'Purchases', href: '/stock/purchases' },
    ] as const;
    expect(stockScreenOf(withPurchases, '/stock/purchases/new')?.key).toBe('purchases');
    const withCounts = [
      ...screens,
      { key: 'counts', label: 'Stock counts', href: '/stock/counts' },
    ] as const;
    expect(stockScreenOf(withCounts, '/stock/counts/0199a3f2')?.key).toBe('counts');
  });
});
