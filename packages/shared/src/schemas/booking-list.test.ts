import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import {
  BOOKING_LIST_QUERY_MAX,
  bookingListItemSchema,
  bookingListPageSchema,
  bookingListQuerySchema as query,
} from './booking.js';

// add-booking-list task 1.2 — the P3.BKG.01 query and answer schemas at each bound (API Part 3 v1.4 · OpenAPI
// `bookingList`, `BookingListItem` · API-ERR-03 · design D3 · owner BL1): ids, the repeated codes, real calendar
// dates, `from` after `to`, the trimmed `q`, the two sort keys and the limit.

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const ID = '0199b2a4-6c00-7000-8000-000000000001';

describe('add-booking-list · the bookings list query', () => {
  it('takes nothing and fills the defaults: sort starts_at, limit 25', () => {
    expect(query.parse({})).toStrictEqual({ limit: 25, sort: 'starts_at' });
  });

  it('keeps three ids as they are and refuses one that is not a UUID, naming it', () => {
    expect(query.parse({ branch_id: ID, employee_id: ID, customer_id: ID })).toMatchObject({
      branch_id: ID,
      employee_id: ID,
      customer_id: ID,
    });
    for (const name of ['branch_id', 'employee_id', 'customer_id']) {
      expect(fails(query, { [name]: 'abc' })).toStrictEqual([`${name}:invalid_format`]);
    }
  });

  it('reads status, channel and location_type once or repeated, each value once', () => {
    expect(query.parse({ status: '1' }).status).toStrictEqual([1]);
    expect(query.parse({ status: ['0', '1', '1', '3'] }).status).toStrictEqual([0, 1, 3]);
    expect(query.parse({ channel: '2', location_type: ['1', '2'] })).toMatchObject({
      channel: [2],
      location_type: [1, 2],
    });
  });

  it('refuses a code outside its list with one issue on the parameter itself', () => {
    expect(fails(query, { status: '4' })).toStrictEqual(['status:invalid_value']);
    expect(fails(query, { status: ['1', '4'] })).toStrictEqual(['status:invalid_value']);
    expect(fails(query, { status: '' })).toStrictEqual(['status:invalid_value']);
    expect(fails(query, { status: '-1' })).toStrictEqual(['status:invalid_value']);
    expect(fails(query, { status: '1.5' })).toStrictEqual(['status:invalid_value']);
    expect(fails(query, { channel: '3' })).toStrictEqual(['channel:invalid_value']);
    expect(fails(query, { channel: '0' })).toStrictEqual(['channel:invalid_value']);
    expect(fails(query, { location_type: '3' })).toStrictEqual(['location_type:invalid_value']);
    expect(fails(query, { location_type: 'home' })).toStrictEqual(['location_type:invalid_value']);
  });

  it('takes real calendar dates only', () => {
    expect(query.parse({ from: '2026-10-05', to: '2026-10-19' })).toMatchObject({
      from: '2026-10-05',
      to: '2026-10-19',
    });
    expect(query.parse({ from: '2026-10-04', to: '2026-10-04' }).from).toBe('2026-10-04');
    expect(fails(query, { from: '2026-02-30' })).toStrictEqual(['from:invalid_format']);
    expect(fails(query, { to: '2026-13-01' })).toStrictEqual(['to:invalid_format']);
    expect(fails(query, { to: '05/10/2026' })).toStrictEqual(['to:invalid_format']);
  });

  it('refuses a from after a sent to, on `to`; a from alone is left to the service', () => {
    expect(fails(query, { from: '2026-10-10', to: '2026-10-09' })).toStrictEqual(['to:custom']);
    expect(query.parse({ from: '2026-10-25' }).from).toBe('2026-10-25');
    expect(query.parse({ to: '2026-10-01' }).to).toBe('2026-10-01');
  });

  it('trims q, reads a blank as absent and bounds it at 255 after trimming', () => {
    expect(query.parse({ q: '  su  ' }).q).toBe('su');
    expect(query.parse({ q: '   ' }).q).toBeUndefined();
    expect(query.parse({ q: '' }).q).toBeUndefined();
    expect(BOOKING_LIST_QUERY_MAX).toBe(255);
    expect(query.parse({ q: 'a'.repeat(255) }).q).toHaveLength(255);
    expect(query.parse({ q: ` ${'a'.repeat(255)} ` }).q).toHaveLength(255);
    expect(fails(query, { q: 'a'.repeat(256) })).toStrictEqual(['q:too_big']);
  });

  it('takes the two sort keys and refuses another', () => {
    expect(query.parse({ sort: 'starts_at' }).sort).toBe('starts_at');
    expect(query.parse({ sort: '-starts_at' }).sort).toBe('-starts_at');
    expect(fails(query, { sort: 'customer_name' })).toStrictEqual(['sort:invalid_value']);
  });

  it('bounds the limit 1 – 100 and the cursor is a non-empty text', () => {
    expect(query.parse({ limit: '1' }).limit).toBe(1);
    expect(query.parse({ limit: '100' }).limit).toBe(100);
    expect(fails(query, { limit: '0' })).toStrictEqual(['limit:too_small']);
    expect(fails(query, { limit: '101' })).toStrictEqual(['limit:too_big']);
    expect(fails(query, { limit: '2.5' })).toStrictEqual(['limit:invalid_type']);
    expect(query.parse({ cursor: 'abc' }).cursor).toBe('abc');
    expect(fails(query, { cursor: '' })).toStrictEqual(['cursor:too_small']);
  });
});

const item = {
  id: ID,
  branch_id: ID,
  business_date: '2026-10-05',
  starts_at: '2026-10-05T10:00:00+06:30',
  ends_at: '2026-10-05T10:45:00+06:30',
  customer_id: ID,
  customer_name: 'Ma Su',
  services_label_mm: 'ဆံပင်ညှပ်, မုတ်ဆိတ်ရိတ်',
  services_label_en: 'Haircut, Shave',
  booked_employee: { id: ID, display_name: 'Ko Aung' },
  channel: 2,
  location_type: 1,
  status: 1,
  total_amount: 13_000,
};

describe('add-booking-list · the bookings list answer', () => {
  it('describes an item with exactly the members of the OpenAPI schema', () => {
    expect(bookingListItemSchema.safeParse(item).success).toBe(true);
    expect(bookingListItemSchema.safeParse({ ...item, services_label_en: null }).success).toBe(
      true,
    );
    expect(bookingListItemSchema.safeParse({ ...item, phone: '+95977123456' }).success).toBe(false);
    expect(bookingListItemSchema.safeParse({ ...item, home_address: 'x' }).success).toBe(false);
  });

  it('bounds an item: a whole non-negative total, a status 0 – 3, a channel 1 – 2', () => {
    expect(bookingListItemSchema.safeParse({ ...item, total_amount: 0 }).success).toBe(true);
    expect(bookingListItemSchema.safeParse({ ...item, total_amount: -1 }).success).toBe(false);
    expect(bookingListItemSchema.safeParse({ ...item, total_amount: 1.5 }).success).toBe(false);
    expect(bookingListItemSchema.safeParse({ ...item, status: 4 }).success).toBe(false);
    expect(bookingListItemSchema.safeParse({ ...item, channel: 3 }).success).toBe(false);
    expect(bookingListItemSchema.safeParse({ ...item, location_type: 0 }).success).toBe(false);
  });

  it('describes a page: items, next_cursor and total', () => {
    expect(
      bookingListPageSchema.safeParse({ items: [item], next_cursor: null, total: 1 }).success,
    ).toBe(true);
    expect(bookingListPageSchema.safeParse({ items: [], next_cursor: 'c', total: 0 }).success).toBe(
      true,
    );
    expect(bookingListPageSchema.safeParse({ items: [], total: 0 }).success).toBe(false);
  });
});
