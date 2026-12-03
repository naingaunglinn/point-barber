// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type CommissionPlan, CommissionPlanStatus } from '@point/shared';

import { COMMISSION_PEOPLE, PLANS } from '../../../../../../test/commission-fixtures';
import { renderPos, routeFetch } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';

// add-commission-plans task 5.5 — the plan form on edit (spec "Edit a plan…" · "A plan is in use…" · AD-PAY-04 ·
// AD-FORM-08 · AD-RT-02 · AD-PERM-02 · design D9): only the changed members and the loaded `updated_at` are
// sent; a plan in use shows its tiers locked with the text "Create a new version" while name, description and
// status stay editable; a stale save keeps the input and offers Reload; a viewer sees text.
const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/finance/commission-plans/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { PlanScreen } = await import('./plan-screen');

const url = (plan: CommissionPlan) => `/api/v1/commission-plans/${plan.id}`;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const sent = (plan: CommissionPlan) => {
  const call = fetchMock.mock.calls.find(
    ([target, init]) => String(target) === url(plan) && init?.method === 'PATCH',
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
const open = async (plan: CommissionPlan, me = COMMISSION_PEOPLE.kyawZin, routes = {}) => {
  routeFetch(fetchMock, { [`GET ${url(plan)}`]: json(200, plan), ...routes });
  renderPos(<PlanScreen id={plan.id} />, { me });
  return screen.findByTestId('plan-form');
};
const save = async () => {
  fireEvent.click(screen.getByTestId('plan-save'));
  await waitFor(() => expect(screen.getByTestId('plan-save').hasAttribute('disabled')).toBe(false));
};

describe('add-commission-plans · Edit a plan', () => {
  it('Scenario: the seeded plan, never assigned — the tier editor is open and a rate change sends only the tiers', async () => {
    const changed = { ...PLANS.point, updated_at: '2026-10-05T10:05:00.456+06:30' };
    await open(PLANS.point, COMMISSION_PEOPLE.kyawZin, {
      [`PATCH ${url(PLANS.point)}`]: json(200, changed),
    });
    expect(screen.getByTestId('tier-editor')).toBeTruthy();
    expect(screen.queryByTestId('plan-locked-note')).toBeNull();
    type('tier-rate-1', '25');
    await save();
    expect(sent(PLANS.point)).toStrictEqual({
      expected_updated_at: '2026-10-05T10:00:00.123+06:30',
      tiers: [
        { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
        { from_amount: 2_250_000, to_amount: null, rate_percent: 25 },
      ],
    });
  });

  it('Scenario: a plan in use — locked tiers with "Create a new version"; name and status stay editable and tiers are not sent', async () => {
    const renamed = {
      ...PLANS.v2,
      name_mm: 'Point v2 b',
      updated_at: '2026-10-05T10:05:00.456+06:30',
    };
    await open(PLANS.v2, COMMISSION_PEOPLE.kyawZin, {
      [`PATCH ${url(PLANS.v2)}`]: json(200, renamed),
    });
    expect(screen.getByTestId('tier-editor-locked')).toBeTruthy();
    expect(screen.queryByTestId('tier-editor')).toBeNull();
    expect(
      within(screen.getByTestId('plan-locked-note')).getByText('Create a new version'),
    ).toBeTruthy();
    type('plan-name-mm', 'Point v2 b');
    fireEvent.click(screen.getByTestId('plan-status-inactive'));
    await save();
    expect(sent(PLANS.v2)).toStrictEqual({
      expected_updated_at: '2026-10-05T10:00:00.123+06:30',
      name_mm: 'Point v2 b',
      status: CommissionPlanStatus.INACTIVE,
    });
  });

  it('Scenario: a stale tab — 409 conflict keeps the input and shows the banner; Reload shows the stored plan', async () => {
    const stored = {
      ...PLANS.flat,
      name_mm: 'Flat 12.5 (edited)',
      updated_at: '2026-10-05T10:09:00.000+06:30',
    };
    let reads = 0;
    await open(PLANS.flat, COMMISSION_PEOPLE.kyawZin, {
      [`GET ${url(PLANS.flat)}`]: () => json(200, reads++ === 0 ? PLANS.flat : stored),
      [`PATCH ${url(PLANS.flat)}`]: json(409, problem(409, 'conflict')),
    });
    type('plan-name-mm', 'My edit');
    await save();
    const banner = await screen.findByTestId('plan-conflict-banner');
    expect((screen.getByTestId('plan-name-mm') as HTMLInputElement).value).toBe('My edit');
    fireEvent.click(within(banner).getByRole('button', { name: /needs text/ }));
    await waitFor(() => expect(screen.queryByTestId('plan-conflict-banner')).toBeNull());
    expect((screen.getByTestId('plan-name-mm') as HTMLInputElement).value).toBe(
      'Flat 12.5 (edited)',
    );
  });

  it('Scenario: plan_in_use from the API (a race) — the alert, nothing lost', async () => {
    await open(PLANS.point, COMMISSION_PEOPLE.kyawZin, {
      [`PATCH ${url(PLANS.point)}`]: json(
        409,
        problem(409, 'plan_in_use', { context: { active_assignment_count: 1 } }),
      ),
    });
    type('tier-rate-0', '16');
    await save();
    expect((await screen.findByTestId('plan-alert')).textContent).toContain(
      'This plan is in use by an assignment.',
    );
    expect((screen.getByTestId('tier-rate-0') as HTMLInputElement).value).toBe('16');
  });

  it('Scenario: a viewer sees the plan as text — no input, no Save', async () => {
    await open(PLANS.point, COMMISSION_PEOPLE.viewer);
    expect(screen.getByTestId('plan-name-text').textContent).toBe('Point ပုံမှန်');
    expect(screen.queryByTestId('plan-save')).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.getByTestId('tier-editor-locked')).toBeTruthy();
  });

  it('Scenario: Ko Zaw at B1 gets the forbidden page and an unknown plan the not-found page', async () => {
    routeFetch(fetchMock, { [`GET ${url(PLANS.point)}`]: json(200, PLANS.point) });
    const { unmount } = renderPos(<PlanScreen id={PLANS.point.id} />, {
      me: COMMISSION_PEOPLE.zaw,
    });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    unmount();
    routeFetch(fetchMock, {});
    renderPos(<PlanScreen id={PLANS.point.id} />, { me: COMMISSION_PEOPLE.kyawZin });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
  });
});
