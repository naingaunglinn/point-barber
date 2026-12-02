// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { renderPos } from '../../test/pos-render';
import { HNIN } from '../../test/purchase-fixtures';
import { LastPurchaseCost } from './LastPurchaseCost';

// add-purchases task 7.5 — spec "The product page and the count review show the cost when it is given" (AD-STK-01 ·
// P6.PRD.04 · PU8 ★): "Last purchase cost" with the amount when `last_unit_cost_amount` is not null, nothing when
// it is null. The row is mounted by the product page of add-product-catalogue.
afterEach(cleanup);

describe('Last purchase cost', () => {
  it('Scenario: Ma Hnin sees the last cost — Last purchase cost 9,000 Ks', () => {
    renderPos(
      <dl>
        <LastPurchaseCost amount={9_000} />
      </dl>,
      { me: HNIN },
    );
    expect(screen.getByTestId('last-purchase-cost').textContent).toBe('Last purchase cost9,000 Ks');
  });

  it('a free purchase line is a cost of 0 Ks, not an absent one', () => {
    renderPos(
      <dl>
        <LastPurchaseCost amount={0} />
      </dl>,
      { me: HNIN },
    );
    expect(screen.getByTestId('last-purchase-cost').textContent).toBe('Last purchase cost0 Ks');
  });

  it('Scenario: Ko Zaw sees none — null shows nothing', () => {
    renderPos(
      <dl>
        <LastPurchaseCost amount={null} />
      </dl>,
      { me: HNIN },
    );
    expect(screen.queryByTestId('last-purchase-cost')).toBeNull();
    expect(screen.queryByText('Last purchase cost')).toBeNull();
  });

  it('shows the Myanmar words in the Myanmar UI', () => {
    renderPos(
      <dl>
        <LastPurchaseCost amount={9_000} />
      </dl>,
      { me: HNIN, locale: 'my' },
    );
    expect(screen.getByTestId('last-purchase-cost').textContent).toContain('နောက်ဆုံး ဝယ်ဈေး');
  });
});
