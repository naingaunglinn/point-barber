// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CommissionPlan } from '@point/shared';

import { COMMISSION_PEOPLE, PLANS } from '../../../../../test/commission-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-commission-plans task 5.3 — the plan list (spec "Plan list is a bounded read…" · AD-PAY-04 · AD-LAY-03 ·
// AD-LIST-02 / 06 · AD-PERM-02 · P5-RULE-01 · design D9): ACTIVE plans by default, the status filter, Show
// archived, the tier summary, the In use chip, the empty state, cards at 360 px, New plan only with
// commission.create, the forbidden page for a branch-scope or no-code user.
const push = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/finance/commission-plans',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const { CommissionPlansScreen } = await import('./commission-plans-screen');

const LIST = '/api/v1/commission-plans?status=1';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  window.history.replaceState(null, '', '/finance/commission-plans');
  mockViewport(1280);
});
afterEach(() => vi.unstubAllGlobals());

const listOf = (items: readonly CommissionPlan[], routes: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, { [`GET ${LIST}`]: json(200, { items }), ...routes });
const requested = () => fetchMock.mock.calls.map(([url]) => String(url));

describe('add-commission-plans · The plan list', () => {
  it('Scenario: U Kyaw Zin — the plans with their tier summary and the In use chip, and New plan', async () => {
    listOf([PLANS.point, PLANS.v2]);
    renderPos(<CommissionPlansScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    await screen.findByTestId(`plan-row-${PLANS.point.id}`);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getAllByRole('cell')[1]?.textContent).toBe(
      '0 – 2,250,000 Ks · 15 %; 2,250,000 – no limit · 20 %',
    );
    expect(screen.getByTestId(`plan-row-${PLANS.v2.id}`).textContent).toBe('Point v2');
    expect(screen.getByTestId(`plan-in-use-${PLANS.v2.id}`).textContent).toBe('In use');
    expect(screen.queryByTestId(`plan-in-use-${PLANS.point.id}`)).toBeNull();
    expect(screen.getByTestId(`plan-row-${PLANS.point.id}`).getAttribute('href')).toBe(
      `/finance/commission-plans/${PLANS.point.id}`,
    );
    fireEvent.click(screen.getByTestId('plan-new'));
    expect(push).toHaveBeenCalledWith('/finance/commission-plans/new');
  });

  it('Scenario: a plan without an English name shows the Myanmar one; the Myanmar UI shows the Myanmar name', async () => {
    listOf([PLANS.point]);
    renderPos(<CommissionPlansScreen />, { me: COMMISSION_PEOPLE.kyawZin, locale: 'my' });
    expect((await screen.findByTestId(`plan-row-${PLANS.point.id}`)).textContent).toBe(
      'Point ပုံမှန်',
    );
  });

  it('Scenario: a viewer sees the list and no New plan', async () => {
    listOf([PLANS.point]);
    renderPos(<CommissionPlansScreen />, { me: COMMISSION_PEOPLE.viewer });
    await screen.findByTestId(`plan-row-${PLANS.point.id}`);
    expect(screen.queryByTestId('plan-new')).toBeNull();
  });

  it('Scenario: Show archived asks for include_archived; the status chips send the codes of the plans shown', async () => {
    listOf([PLANS.point], {
      [`GET ${LIST}&include_archived=true`]: json(200, { items: [PLANS.point] }),
      'GET /api/v1/commission-plans?status=1&status=0': json(200, {
        items: [PLANS.point, PLANS.flat],
      }),
    });
    renderPos(<CommissionPlansScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    await screen.findByTestId(`plan-row-${PLANS.point.id}`);
    fireEvent.click(screen.getByTestId('plans-archived'));
    await waitFor(() => expect(requested()).toContain(`${LIST}&include_archived=true`));
    fireEvent.click(screen.getByTestId('plans-archived'));
    fireEvent.click(screen.getByRole('button', { name: 'Inactive' }));
    await screen.findByTestId(`plan-row-${PLANS.flat.id}`);
    expect(requested()).toContain('/api/v1/commission-plans?status=1&status=0');
    // An INACTIVE plan carries the muted badge; an ACTIVE one has none.
    const flat = screen
      .getAllByRole('row')
      .find((row) => within(row).queryByText('Flat 12.5') !== null);
    expect(within(flat!).getByText('Inactive')).toBeTruthy();
    expect(screen.getByTestId(`plan-row-${PLANS.flat.id}`).closest('tr')?.textContent).toContain(
      '0 – no limit · 12.5 %',
    );
  });

  it('Scenario: no plan — the empty state', async () => {
    listOf([]);
    renderPos(<CommissionPlansScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    expect(await screen.findByText('[needs text] commission.list.empty')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('Scenario: at 360 px the plans are cards, not a table', async () => {
    mockViewport(360);
    listOf([PLANS.point, PLANS.v2]);
    renderPos(<CommissionPlansScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    await screen.findByTestId(`plan-row-${PLANS.point.id}`);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByTestId(`plan-in-use-${PLANS.v2.id}`)).toBeTruthy();
  });

  it('Scenario: Ma Hnin, Ko Aung and Ko Zaw at B1 get the forbidden page and no request', async () => {
    listOf([PLANS.point]);
    for (const me of [COMMISSION_PEOPLE.hnin, COMMISSION_PEOPLE.aung, COMMISSION_PEOPLE.zaw]) {
      const { unmount } = renderPos(<CommissionPlansScreen />, { me });
      expect(await screen.findByTestId('refused-page')).toBeTruthy();
      unmount();
    }
    expect(requested().filter((url) => url.includes('commission-plans'))).toStrictEqual([]);
  });
});
