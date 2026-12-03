import { describe, expect, it } from 'vitest';

import { ID } from '../../test/site-fixtures';
import { bookingHref } from './booking-href';

// add-public-website-pages task 5.2 — spec "Every Book button is a real link to the booking entry address".
describe('bookingHref', () => {
  it('the bare entry', () => {
    expect(bookingHref({ locale: 'en' })).toBe('/en/book');
    expect(bookingHref({ locale: 'my' })).toBe('/my/book');
  });

  it('Scenario: A barber card’s link — branch, then barber', () => {
    expect(bookingHref({ locale: 'en', branch: 'B3', barber: ID.koAung })).toBe(
      `/en/book?branch=B3&barber=${ID.koAung}`,
    );
  });

  it('Scenario: A service row’s link — branch, then svc', () => {
    expect(bookingHref({ locale: 'en', branch: 'B3', service: ID.haircut })).toBe(
      `/en/book?branch=B3&svc=${ID.haircut}`,
    );
  });
});
