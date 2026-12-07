// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { COMMISSION_PEOPLE, PLANS } from '../../../../../../test/commission-fixtures';
import { renderPos, routeFetch } from '../../../../../../test/pos-render';
import { json, problem } from '../../../../../../test/render';

// add-commission-plans task 5.5 — the plan form on create (spec "Create a plan" · "Tier rules…" · AD-PAY-04 ·
// AD-FORM-01 … 05 · AD-FORM-08 · AD-PERM-02 · design D9): one open tier to start, the name required, the
// tiers judged before Save, the server's refusals at their field or in the alert, the unsaved-changes guard,
// the forbidden page without company-scope commission.create.
const push = vi.hoisted(() => vi.fn());
const replace = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/finance/commission-plans/new',
  useSearchParams: () => new URLSearchParams(),
}));
const { NewPlanScreen } = await import('./new-plan-screen');

const CREATE = 'POST /api/v1/commission-plans';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  replace.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const type = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
const sentBody = () => {
  const call = fetchMock.mock.calls.find(
    ([url, init]) => `${init?.method} ${String(url)}` === CREATE,
  );
  return call === undefined ? undefined : (JSON.parse(String(call[1]?.body)) as unknown);
};
const save = async () => {
  fireEvent.click(screen.getByTestId('plan-save'));
  await waitFor(() => expect(screen.getByTestId('plan-save').hasAttribute('disabled')).toBe(false));
};

describe('add-commission-plans · New plan', () => {
  it('Scenario: "Flat 12.5" — one open tier from 0 at 12.5 % is created and the plan page opens', async () => {
    routeFetch(fetchMock, { [CREATE]: json(201, PLANS.flat) });
    renderPos(<NewPlanScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    expect(screen.getByTestId('tier-to-0').textContent).toBe('no limit');
    type('plan-name-mm', 'Flat 12.5');
    type('tier-rate-0', '12.5');
    await save();
    expect(sentBody()).toStrictEqual({
      name_mm: 'Flat 12.5',
      tiers: [{ from_amount: 0, to_amount: null, rate_percent: 12.5 }],
    });
    // The guard's bypass opens the new plan in place of the form's history entry.
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(`/finance/commission-plans/${PLANS.flat.id}`),
    );
  });

  it('Scenario: "Point v2" with two tiers — whole-kyat integers, the English name and the description are sent', async () => {
    routeFetch(fetchMock, { [CREATE]: json(201, PLANS.v2) });
    renderPos(<NewPlanScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    type('plan-name-mm', 'Point v2');
    type('plan-name-en', 'Point v2');
    type('plan-description', 'From October');
    type('tier-rate-0', '15');
    fireEvent.click(screen.getByTestId('tier-add'));
    fireEvent.change(within(screen.getByTestId('tier-row-0')).getByLabelText(/^To \(blank/), {
      target: { value: '2250000' },
    });
    type('tier-rate-1', '20');
    await save();
    expect(sentBody()).toStrictEqual({
      name_mm: 'Point v2',
      name_en: 'Point v2',
      description_mm: 'From October',
      tiers: [
        { from_amount: 0, to_amount: 2_250_000, rate_percent: 15 },
        { from_amount: 2_250_000, to_amount: null, rate_percent: 20 },
      ],
    });
  });

  it('Scenario: no name, a blank rate or a broken tier — nothing is sent and the fields say why', async () => {
    renderPos(<NewPlanScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    await save();
    expect(sentBody()).toBeUndefined();
    expect(screen.getAllByText('This field is required.')).toHaveLength(2); // the name and the rate
    type('plan-name-mm', 'Broken');
    type('tier-rate-0', '12.505');
    await save();
    expect(sentBody()).toBeUndefined();
    expect(screen.getByText(/tiersReason\.rate_decimals/)).toBeTruthy();
  });

  it('Scenario: the same name twice — 409 already_exists under the name, the input kept', async () => {
    routeFetch(fetchMock, { [CREATE]: json(409, problem(409, 'already_exists')) });
    renderPos(<NewPlanScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    type('plan-name-mm', 'Point ပုံမှန်');
    type('tier-rate-0', '10');
    await save();
    const field = screen.getByTestId('plan-name-mm').closest('[data-slot="form-field"]')!;
    expect(within(field as HTMLElement).getByText(/already exists/)).toBeTruthy();
    expect((screen.getByTestId('plan-name-mm') as HTMLInputElement).value).toBe('Point ပုံမှန်');
    expect(push).not.toHaveBeenCalled();
  });

  it('Scenario: tiers_invalid from the API — the alert and the hint of its reason', async () => {
    routeFetch(fetchMock, {
      [CREATE]: json(422, problem(422, 'tiers_invalid', { context: { reason: 'gap' } })),
    });
    renderPos(<NewPlanScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    type('plan-name-mm', 'Gap');
    type('tier-rate-0', '10');
    await save();
    const alert = await screen.findByTestId('plan-alert');
    expect(alert.textContent).toContain('The tiers are not valid.');
    expect(screen.getByTestId('plan-alert-reason').textContent).toContain('tiersReason.gap');
  });

  it('Scenario: Cancel with nothing typed goes back; after typing it asks "Discard changes?"', async () => {
    renderPos(<NewPlanScreen />, { me: COMMISSION_PEOPLE.kyawZin });
    fireEvent.click(screen.getByTestId('plan-cancel'));
    expect(push).toHaveBeenCalledWith('/finance/commission-plans');
    push.mockReset();
    type('plan-name-mm', 'Draft');
    fireEvent.click(screen.getByTestId('plan-cancel'));
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard changes?' });
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard' }));
    expect(replace).toHaveBeenCalledWith('/finance/commission-plans');
  });

  it('Scenario: a viewer, Ko Zaw at B1 and Ma Hnin get the forbidden page', () => {
    for (const me of [COMMISSION_PEOPLE.viewer, COMMISSION_PEOPLE.zaw, COMMISSION_PEOPLE.hnin]) {
      const { unmount } = renderPos(<NewPlanScreen />, { me });
      expect(screen.getByTestId('refused-page')).toBeTruthy();
      expect(screen.queryByTestId('plan-form')).toBeNull();
      unmount();
    }
  });
});
