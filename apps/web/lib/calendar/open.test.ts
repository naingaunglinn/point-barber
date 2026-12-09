import { describe, expect, it } from 'vitest';

import { bookingDetailAddress } from './open';

// add-booking-calendar task 5.2 — a block opens the detail drawer at `?drawer=booking:<id>`, the view stays.

describe('add-booking-calendar · bookingDetailAddress', () => {
  it('Scenario: the branch and the date stay, the drawer is added with its colon unescaped', () => {
    expect(
      bookingDetailAddress({ pathname: '/calendar', search: '?branch=b3&date=2026-10-05' }, 'bk-4'),
    ).toBe('/calendar?branch=b3&date=2026-10-05&drawer=booking:bk-4');
  });
  it('Scenario: another drawer in the address is replaced, not doubled', () => {
    expect(
      bookingDetailAddress(
        { pathname: '/calendar', search: '?date=2026-10-05&drawer=booking:new' },
        'bk-4',
      ),
    ).toBe('/calendar?date=2026-10-05&drawer=booking:bk-4');
  });
});
