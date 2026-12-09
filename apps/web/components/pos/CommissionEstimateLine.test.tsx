// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { meOf, saleOf } from '../../test/pos-fixtures';
import { renderPos } from '../../test/pos-render';

// add-commission-estimate task 3.8 — "The checkout shows the estimate line for the performer, with its breakdown" (AD-POS-07
// item 5 · D-COM-04 · AD-HELP-02 · AD-PERM-05 · CE1 = A · CE4 = A): the line with the flag ON in English and Myanmar; nothing
// with the flag OFF or with a null estimate; the breakdown shows this sale, the month so far and the estimate.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/sales/x',
  useSearchParams: () => new URLSearchParams(),
}));
const { CommissionEstimateLine } = await import('./CommissionEstimateLine');

const ESTIMATE = {
  estimate_amount: 5_500,
  base_amount: 30_000,
  month_to_date_base_amount: 2_240_000,
  note: 'final_at_month_end' as const,
};
const on = meOf({ effective: { show_own_earnings: true } });
const off = meOf({ effective: { show_own_earnings: false } });
afterEach(cleanup);

describe('Checkout — the commission estimate line', () => {
  it('Scenario: Flag ON — "Est. commission ~5,500 Ks · final at month end"', () => {
    renderPos(<CommissionEstimateLine sale={saleOf({ commission_estimate: ESTIMATE })} />, {
      me: on,
    });
    expect(screen.getByTestId('commission-estimate-line').textContent).toBe(
      'Est. commission ~5,500 Ks · final at month end',
    );
  });

  it('Scenario: Myanmar — the amount is written 5,500 ကျပ် and the words come from the language file', () => {
    renderPos(<CommissionEstimateLine sale={saleOf({ commission_estimate: ESTIMATE })} />, {
      me: on,
      locale: 'my',
    });
    expect(screen.getByTestId('commission-estimate-line').textContent).toBe(
      'ကော်မရှင် ခန့်မှန်း ~5,500 ကျပ် · လကုန်မှ အတည်ဖြစ်မယ်',
    );
  });

  it('Scenario: Flag OFF — nothing is rendered, even when the answer carries an estimate', () => {
    renderPos(<CommissionEstimateLine sale={saleOf({ commission_estimate: ESTIMATE })} />, {
      me: off,
    });
    expect(screen.queryByTestId('commission-estimate')).toBeNull();
  });

  it('Scenario: No estimate (null: not the performer, or no plan) — nothing is rendered', () => {
    renderPos(<CommissionEstimateLine sale={saleOf({ commission_estimate: null })} />, { me: on });
    expect(screen.queryByTestId('commission-estimate')).toBeNull();
  });

  it('Scenario: The breakdown — this sale 30,000, month so far 2,240,000, estimate 5,500, no tiers', () => {
    renderPos(<CommissionEstimateLine sale={saleOf({ commission_estimate: ESTIMATE })} />, {
      me: on,
    });
    fireEvent.click(screen.getByText('How is this calculated?'));
    expect(screen.getByTestId('commission-estimate-base').textContent).toBe('30,000 Ks');
    expect(screen.getByTestId('commission-estimate-month').textContent).toBe('2,240,000 Ks');
    expect(screen.getByTestId('commission-estimate-amount').textContent).toBe('5,500 Ks');
    expect(screen.getByTestId('commission-estimate-help').textContent).not.toMatch(/%/);
  });
});
