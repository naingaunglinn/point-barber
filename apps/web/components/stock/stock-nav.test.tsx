// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { AUNG, HNIN, VIEWER, WATCHER } from '../../test/stock-fixtures';
const { stockScreenOf, useStockScreens } = await import('./stock-nav');

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/stock/levels',
  useSearchParams: () => new URLSearchParams(),
}));

// add-stock-levels-usage tasks 6.1 / 7.x — spec "The Stock menu gains Stock levels, Movements and Usage" (AD-NAV-02 ·
// AD-PERM-02): *Stock levels* and *Movements* with any `stock.*` code, *Usage* with `stock.usage`, in that
// order; a user with no stock code sees no Stock menu.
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
  it('Scenario: The barber’s Stock menu — Stock levels, Movements and Usage', () => {
    renderPos(<Screens />, { me: AUNG });
    expect(lines()).toStrictEqual([
      'Stock levels /stock/levels',
      'Movements /stock/movements',
      'Usage /stock/usage',
    ]);
  });

  it('Scenario: The manager’s Stock menu lists the three', () => {
    renderPos(<Screens />, { me: HNIN });
    expect(lines()).toHaveLength(3);
  });

  it('a holder of `stock.view` only has no Usage', () => {
    renderPos(<Screens />, { me: WATCHER });
    expect(lines()).toStrictEqual(['Stock levels /stock/levels', 'Movements /stock/movements']);
  });

  it('Scenario: No stock code — the menu is empty', () => {
    renderPos(<Screens />, { me: VIEWER });
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('the screen of a path: the most specific address wins, other paths belong to none', () => {
    const screens = [
      { key: 'levels', label: 'Stock levels', href: '/stock/levels' },
      { key: 'movements', label: 'Movements', href: '/stock/movements' },
      { key: 'usage', label: 'Usage', href: '/stock/usage' },
    ] as const;
    expect(stockScreenOf(screens, '/stock/levels')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/movements/0199a3f2')?.key).toBe('movements');
    expect(stockScreenOf(screens, '/stock/usage')?.key).toBe('usage');
    expect(stockScreenOf(screens, '/stock/purchases')).toBeUndefined();
    expect(stockScreenOf(screens, '/today')).toBeUndefined();
  });
});
