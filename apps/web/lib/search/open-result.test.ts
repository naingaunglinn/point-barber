import { describe, expect, it } from 'vitest';

import { resultAddress } from './open-result';

// add-global-search tasks 3.2 / 5.2 — "Opening a customer SHALL go to /customers/<id>, a booking SHALL open the
// booking drawer ?drawer=booking:<id> over the current page, a sale to /sales/<id> and an employee to
// /employees/<id>" (AD-NAV-06 · AD-LIST-03).
const ID = '0199a3f2-0000-7000-8010-000000000001';
const TODAY = { pathname: '/today', search: '' };

describe('resultAddress', () => {
  it('a customer, a sale and an employee have a page of their own', () => {
    expect(resultAddress('customer', ID, TODAY)).toBe(`/customers/${ID}`);
    expect(resultAddress('sale', ID, TODAY)).toBe(`/sales/${ID}`);
    expect(resultAddress('employee', ID, TODAY)).toBe(`/employees/${ID}`);
  });

  it('a booking opens its drawer over the page the person is on', () => {
    expect(resultAddress('booking', ID, TODAY)).toBe(`/today?drawer=booking:${ID}`);
  });

  it('the other parameters stay, and a drawer already open is replaced', () => {
    expect(
      resultAddress('booking', ID, { pathname: '/customers', search: 'q=su&drawer=booking:old' }),
    ).toBe(`/customers?q=su&drawer=booking:${ID}`);
  });
});
