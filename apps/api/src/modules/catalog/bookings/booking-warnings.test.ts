import { describe, expect, it } from 'vitest';

import { WARNING_ITEMS_MAX } from '../../../common/limits.js';
import {
  bookingItem,
  cut,
  notEligibleWarning,
  priceRaisedWarning,
  serviceInactiveWarning,
} from './booking-warnings.js';
import type { CatalogueBooking } from './catalogue-bookings.port.js';

// add-booking-config-warnings task 2.1 — "A booking warning item names the booking, never the customer" (owner
// BW5 ★ · CG-ARCH-09): the item, the cut at 1,000 and the three builders.
const PHYO: CatalogueBooking = {
  booking_id: '0199a3f2-0000-7000-8a00-000000000101',
  employee_id: '0199a3f2-0000-7000-8003-00000000e005',
  branch_id: '0199a3f2-0000-7000-8001-000000000b03',
  location_type: 1,
  business_date: '2026-10-05',
  starts_at: new Date('2026-10-05T16:00:00+06:30'),
  ends_at: new Date('2026-10-05T16:45:00+06:30'),
  items: [{ service_id: 's1', service_variant_id: null }],
};

describe('bookingItem', () => {
  it('Scenario: the item of Ko Phyo’s booking — five members, Myanmar times, nothing else', () => {
    expect(bookingItem(PHYO)).toStrictEqual({
      booking_id: PHYO.booking_id,
      employee_id: PHYO.employee_id,
      branch_id: PHYO.branch_id,
      starts_at: '2026-10-05T16:00:00+06:30',
      ends_at: '2026-10-05T16:45:00+06:30',
    });
  });

  it('adds the service it is listed for in the eligibility warning', () => {
    expect(bookingItem(PHYO, 'haircut')).toMatchObject({ service_id: 'haircut' });
  });
});

describe('cut', () => {
  it('keeps 1,000 rows as they are', () => {
    const rows = Array.from({ length: WARNING_ITEMS_MAX }, (_, index) => index);
    expect(cut(rows)).toStrictEqual({ kept: rows, cut: false });
  });

  it('keeps the first 1,000 of 1,001 and says so', () => {
    const rows = Array.from({ length: WARNING_ITEMS_MAX + 1 }, (_, index) => index);
    const result = cut(rows);
    expect(result.cut).toBe(true);
    expect(result.kept).toHaveLength(WARNING_ITEMS_MAX);
    expect(result.kept.at(-1)).toBe(WARNING_ITEMS_MAX - 1);
  });
});

describe('the builders', () => {
  const items = [bookingItem(PHYO)];

  it('carry their code, params.count = the items, and the items', () => {
    expect(serviceInactiveWarning(items)).toStrictEqual({
      code: 'service_inactive_with_bookings',
      params: { count: 1 },
      items,
    });
    expect(priceRaisedWarning(items)?.code).toBe('price_raised_with_bookings');
    expect(notEligibleWarning(items)?.code).toBe('not_eligible_with_bookings');
  });

  it('answer null for no booking', () => {
    expect(serviceInactiveWarning([])).toBeNull();
    expect(priceRaisedWarning([])).toBeNull();
    expect(notEligibleWarning([])).toBeNull();
  });
});
