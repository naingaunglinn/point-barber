// @vitest-environment jsdom
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { KO_AUNG, KYAW_ZIN } from '../../../test/dashboard-fixtures';
import { renderPos } from '../../../test/pos-render';

// add-dashboards task 3.4 — spec "The start page is Home for tile and card holders" (AD-NAV-01 · owner DS1 ★): `/` opens
// Home for a user who holds a tile code and Today for every other user, the query kept (add-walkin-visit-checkout task 10.1).
const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace, refresh: vi.fn() }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(search.value),
}));
const { StartRedirect } = await import('./start-redirect');

beforeEach(() => {
  replace.mockReset();
  search.value = '';
});
afterEach(cleanup);

describe('the start page', () => {
  it('Scenario: Two start pages — U Kyaw Zin lands on Home, Ko Aung on Today', () => {
    renderPos(<StartRedirect />, { me: KYAW_ZIN });
    expect(replace).toHaveBeenLastCalledWith('/home');
    cleanup();
    renderPos(<StartRedirect />, { me: KO_AUNG });
    expect(replace).toHaveBeenLastCalledWith('/today');
  });

  it('keeps the query: `/?branch=B3` opens `/home?branch=B3` or `/today?branch=B3`', () => {
    search.value = 'branch=B3';
    renderPos(<StartRedirect />, { me: KYAW_ZIN });
    expect(replace).toHaveBeenLastCalledWith('/home?branch=B3');
    cleanup();
    renderPos(<StartRedirect />, { me: KO_AUNG });
    expect(replace).toHaveBeenLastCalledWith('/today?branch=B3');
  });
});
