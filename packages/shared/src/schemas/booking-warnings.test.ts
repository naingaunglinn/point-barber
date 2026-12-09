import { describe, expect, it } from 'vitest';

import {
  BookingWarningCode,
  bookingWarningItemSchema,
  bookingWarningSchema,
  variantsArchivedItemSchema,
} from './booking-warnings.js';

// add-booking-config-warnings task 1.2 — "A booking warning item names the booking, never the customer"
// (P2.SHF.07 · API-DATA-10 · owner BW5 ★ · BW6 ★): the item is strict, so no customer member passes.
const B3 = '0199a3f2-0000-7000-8001-000000000b03';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const BOOKING = '0199a3f2-0000-7000-8a00-000000000101';
const item = {
  booking_id: BOOKING,
  employee_id: KO_MIN,
  branch_id: B3,
  starts_at: '2026-10-05T16:00:00+06:30',
  ends_at: '2026-10-05T16:45:00+06:30',
};

describe('bookingWarningItemSchema', () => {
  it('accepts the five members, and service_id for the eligibility warning', () => {
    expect(bookingWarningItemSchema.parse(item)).toStrictEqual(item);
    const withService = { ...item, service_id: '0199a3f2-0000-7000-8005-000000000001' };
    expect(bookingWarningItemSchema.parse(withService)).toStrictEqual(withService);
  });

  it('refuses a customer name, a phone, an amount and a note', () => {
    for (const member of ['customer_name', 'customer_phone', 'unit_price_amount', 'note']) {
      expect(bookingWarningItemSchema.safeParse({ ...item, [member]: 'x' }).success).toBe(false);
    }
  });

  it('needs the times in the Myanmar ISO form', () => {
    expect(bookingWarningItemSchema.safeParse({ ...item, starts_at: '2026-10-05' }).success).toBe(
      false,
    );
  });
});

describe('bookingWarningSchema', () => {
  it('holds one of the three codes and the count of its items', () => {
    const warning = {
      code: BookingWarningCode.SERVICE_INACTIVE_WITH_BOOKINGS,
      params: { count: 1 },
      items: [item],
    };
    expect(bookingWarningSchema.parse(warning)).toStrictEqual(warning);
    expect(bookingWarningSchema.safeParse({ ...warning, code: 'variants_archived' }).success).toBe(
      false,
    );
    expect(Object.values(BookingWarningCode)).toStrictEqual([
      'service_inactive_with_bookings',
      'price_raised_with_bookings',
      'not_eligible_with_bookings',
    ]);
  });
});

describe('variantsArchivedItemSchema', () => {
  it('a combination archived with bookings only has rows = []', () => {
    const variant = {
      service_variant_id: '0199a3f2-0000-7000-8017-000000000004',
      label_mm: 'အညို · တိုတို',
      label_en: 'Brown · Short',
      rows: [],
      bookings: [item],
    };
    expect(variantsArchivedItemSchema.parse(variant)).toStrictEqual(variant);
  });
});
