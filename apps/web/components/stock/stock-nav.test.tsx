// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { renderPos } from '../../test/pos-render';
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

  it('the screen of a path: the most specific address wins, other paths belong to none', () => {
    const screens = [{ key: 'levels', label: 'Stock levels', href: '/stock/levels' }] as const;
    expect(stockScreenOf(screens, '/stock/levels')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/levels/anything')?.key).toBe('levels');
    expect(stockScreenOf(screens, '/stock/purchases')).toBeUndefined();
    expect(stockScreenOf(screens, '/today')).toBeUndefined();
  });
});
