import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  CALENDAR_MAX_DAYS,
  calendarBookingSchema,
  calendarBookingsQuerySchema,
  calendarBookingsSchema,
} from './calendar.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';

// add-booking-calendar task 1.2 (tests first) — the P3.BKG.02 query at each bound (OpenAPI `calendarBookings`,
// spec "Calendar feed checks its date range and its target" · API-ERR-03 · D-PLT-15) and the `CalendarBooking`
// item: the 14 members of a whole item, the four non-null members of a redacted one.

/** The `errors[]` the API answers for a schema failure: the catalogue code or the Zod issue name. */
function fieldErrorsOf(schema: z.ZodType, value: unknown): { field: string; code: string }[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({
    field: issue.path.map(String).join('.'),
    code: issue.message.startsWith(CATALOGUE_CODE_PREFIX)
      ? issue.message.slice(CATALOGUE_CODE_PREFIX.length)
      : issue.code,
  }));
}

const B3 = '0199b2a4-6c00-7000-8000-0000000000b3';
const E4 = '0199b2a4-6c00-7000-8000-0000000000e4';
const ITEM = '0199b2a4-6c00-7000-8000-000000000001';

const query = (change: Record<string, unknown> = {}) => ({
  branch_id: B3,
  from: '2026-10-05',
  to: '2026-10-05',
  ...change,
});

describe('add-booking-calendar · booking · Calendar feed checks its date range and its target', () => {
  it('Scenario: At the 42-day limit and one day past it', () => {
    expect(CALENDAR_MAX_DAYS).toBe(42);
    // 2026-10-05 + 42 days = 2026-11-16 (26 days to 31/Oct + 16); the next day is the 43rd.
    expect(fieldErrorsOf(calendarBookingsQuerySchema, query({ to: '2026-11-16' }))).toStrictEqual(
      [],
    );
    expect(fieldErrorsOf(calendarBookingsQuerySchema, query({ to: '2026-11-17' }))).toStrictEqual([
      { field: 'to', code: 'too_big' },
    ]);
  });

  it('Scenario: The end before the start — end_before_start on to', () => {
    expect(fieldErrorsOf(calendarBookingsQuerySchema, query({ to: '2026-10-04' }))).toStrictEqual([
      { field: 'to', code: 'end_before_start' },
    ]);
  });

  it('Scenario: Neither a branch nor an employee — an issue on branch_id', () => {
    expect(
      fieldErrorsOf(calendarBookingsQuerySchema, { from: '2026-10-05', to: '2026-10-05' }),
    ).toStrictEqual([{ field: 'branch_id', code: 'custom' }]);
    expect(
      fieldErrorsOf(calendarBookingsQuerySchema, {
        employee_id: E4,
        from: '2026-10-05',
        to: '2026-10-05',
      }),
    ).toStrictEqual([]);
    expect(fieldErrorsOf(calendarBookingsQuerySchema, query({ employee_id: E4 }))).toStrictEqual(
      [],
    );
  });

  it('from and to are required business dates; a bad id names its field', () => {
    expect(fieldErrorsOf(calendarBookingsQuerySchema, { branch_id: B3 })).toStrictEqual([
      { field: 'from', code: 'invalid_type' },
      { field: 'to', code: 'invalid_type' },
    ]);
    expect(
      fieldErrorsOf(calendarBookingsQuerySchema, query({ from: '05/Oct/2026' })),
    ).toStrictEqual([{ field: 'from', code: 'invalid_format' }]);
    expect(
      fieldErrorsOf(calendarBookingsQuerySchema, query({ branch_id: 'not-an-id' })),
    ).toStrictEqual([{ field: 'branch_id', code: 'invalid_format' }]);
  });

  it('include_cancelled defaults to false and reads the query-string words', () => {
    expect(calendarBookingsQuerySchema.parse(query()).include_cancelled).toBe(false);
    expect(
      calendarBookingsQuerySchema.parse(query({ include_cancelled: 'true' })).include_cancelled,
    ).toBe(true);
    expect(
      calendarBookingsQuerySchema.parse(query({ include_cancelled: 'false' })).include_cancelled,
    ).toBe(false);
    expect(
      fieldErrorsOf(calendarBookingsQuerySchema, query({ include_cancelled: 'yes' })),
    ).toStrictEqual([{ field: 'include_cancelled', code: 'invalid_value' }]);
  });
});

const whole = {
  id: ITEM,
  branch_id: B3,
  booked_employee_id: E4,
  customer_name: 'Ma Su',
  starts_at: '2026-10-05T10:00:00+06:30',
  ends_at: '2026-10-05T10:45:00+06:30',
  block_starts_at: '2026-10-05T10:00:00+06:30',
  block_ends_at: '2026-10-05T10:45:00+06:30',
  status: 1,
  channel: 2,
  location_type: 1,
  services_label_mm: 'ဆံပင်ညှပ်, မုတ်ဆိတ်ရိတ်',
  services_label_en: 'Haircut, Shave',
  redacted: false,
};

const redacted = {
  id: null,
  branch_id: B3,
  booked_employee_id: E4,
  customer_name: null,
  starts_at: null,
  ends_at: null,
  block_starts_at: '2026-10-05T10:00:00+06:30',
  block_ends_at: '2026-10-05T10:30:00+06:30',
  status: null,
  channel: null,
  location_type: null,
  services_label_mm: null,
  services_label_en: null,
  redacted: true,
};

describe('add-booking-calendar · booking · CalendarBooking — a whole item and a redacted one', () => {
  it('a whole item has the 14 members; a redacted one nulls every member but the four', () => {
    expect(Object.keys(whole)).toHaveLength(14);
    expect(calendarBookingSchema.safeParse(whole).success).toBe(true);
    expect(calendarBookingSchema.safeParse(redacted).success).toBe(true);
    expect(calendarBookingsSchema.safeParse({ items: [whole, redacted] }).success).toBe(true);
    expect(calendarBookingsSchema.safeParse({ items: [] }).success).toBe(true);
  });

  it('a redacted item that carries a customer, or a whole item without one, is refused', () => {
    expect(calendarBookingSchema.safeParse({ ...redacted, customer_name: 'Ma Su' }).success).toBe(
      false,
    );
    expect(calendarBookingSchema.safeParse({ ...whole, customer_name: null }).success).toBe(false);
    expect(calendarBookingSchema.safeParse({ ...whole, id: null }).success).toBe(false);
  });

  it('no phone, address or amount member is accepted', () => {
    expect(calendarBookingSchema.safeParse({ ...whole, phone: '+95977123456' }).success).toBe(
      false,
    );
    expect(calendarBookingSchema.safeParse({ ...whole, total_amount: 1 }).success).toBe(false);
  });

  it('status, channel and location are the named codes', () => {
    expect(calendarBookingSchema.safeParse({ ...whole, status: 4 }).success).toBe(false);
    expect(calendarBookingSchema.safeParse({ ...whole, status: 0 }).success).toBe(true);
    expect(calendarBookingSchema.safeParse({ ...whole, channel: 3 }).success).toBe(false);
    expect(calendarBookingSchema.safeParse({ ...whole, location_type: 2 }).success).toBe(true);
  });
});
