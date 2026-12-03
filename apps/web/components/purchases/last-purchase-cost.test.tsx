// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { renderStaff } from '../../test/render';
import { LastPurchaseCost } from './LastPurchaseCost';

// add-purchases task 7.5 — spec "The product page and the count review show the cost when it is given" (AD-STK-01 ·
// P6.PRD.04 · PU8 ★): "Last purchase cost" with the amount when `last_unit_cost_amount` is not null, nothing when
// it is null. The row is mounted by the product page of add-product-catalogue.
afterEach(cleanup);

const show = (amount: number | null) =>
  renderStaff(
    <dl>
      <LastPurchaseCost amount={amount} />
    </dl>,
  );

describe('Last purchase cost', () => {
  it('Scenario: Ma Hnin sees the last cost — Last purchase cost 9,000 Ks', () => {
    show(9_000);
    expect(screen.getByTestId('last-purchase-cost').textContent).toBe('Last purchase cost9,000 Ks');
  });

  it('a free purchase line is a cost of 0 Ks, not an absent one', () => {
    show(0);
    expect(screen.getByTestId('last-purchase-cost').textContent).toBe('Last purchase cost0 Ks');
  });

  it('Scenario: Ko Zaw sees none — null shows nothing', () => {
    show(null);
    expect(screen.queryByText('Last purchase cost')).toBeNull();
  });
});
