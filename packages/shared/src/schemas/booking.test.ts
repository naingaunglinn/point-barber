import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { BookingCancelActor, BookingChannel, BookingStatus } from '../constants/status.js';
import {
  BookingLimits,
  bookingCancelInfoSchema,
  bookingCreateSchema as create,
  bookingCreatedSchema,
  bookingDetailsUpdateSchema as details,
  bookingItemSchema,
  bookingSchema,
  cancelRequestSchema as cancel,
  myBookingsQuerySchema as myQuery,
  rescheduleDatesQuerySchema as datesQuery,
  rescheduleRequestSchema as reschedule,
  rescheduleSlotsQuerySchema as slotsQuery,
} from './booking.js';

// add-staff-booking task 2.1 — the P3.BKG.03 – 06 schemas at each bound (API Part 3 v1.4 · OpenAPI `BookingCreate` ·
// owner SB3 · API-ERR-03): the token, the item list, the phone and name, the 1,000-character address texts and the
// address of a BRANCH booking.

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const ID = '0199b2a4-6c00-7000-8000-000000000001';
const T1 = 'A'.repeat(43);
const AT = '2026-10-05T14:00:00+06:30';
const BRANCH = 1;
const HOME = 2;

const body = (change: Record<string, unknown> = {}) => ({
  manage_token: T1,
  branch_id: ID,
  location_type: BRANCH,
  booked_employee_id: ID,
  starts_at: AT,
  items: [{ service_id: ID }],
  phone: '09 7712 3456',
  customer_name: 'Ma Su',
  ...change,
});

describe('bookingCreateSchema — the manage token (D-BKG-11 · API-IDEM-03)', () => {
  it('Scenario: A good token — 43 characters of base64url, `_` and `-` included', () => {
    expect(create.safeParse(body()).success).toBe(true);
    expect(create.safeParse(body({ manage_token: `${'a-_'.repeat(14)}Z` })).success).toBe(true);
    expect(BookingLimits.MANAGE_TOKEN_LENGTH).toBe(43);
  });

  it('Scenario: 42 characters, 44 characters and a missing token name manage_token', () => {
    expect(fails(create, body({ manage_token: 'A'.repeat(42) }))).toStrictEqual([
      'manage_token:invalid_format',
    ]);
    expect(fails(create, body({ manage_token: 'A'.repeat(44) }))).toStrictEqual([
      'manage_token:invalid_format',
    ]);
    expect(fails(create, { ...body(), manage_token: undefined })).toStrictEqual([
      'manage_token:invalid_type',
    ]);
  });

  it('Scenario: A character outside base64url — 42 × A followed by +', () => {
    expect(fails(create, body({ manage_token: `${'A'.repeat(42)}+` }))).toStrictEqual([
      'manage_token:invalid_format',
    ]);
    expect(fails(create, body({ manage_token: `${'A'.repeat(42)}=` }))).toStrictEqual([
      'manage_token:invalid_format',
    ]);
  });
});

describe('bookingCreateSchema — items, phone and name', () => {
  it('Scenario: No item — an empty list is 400, six items are fine (no maximum for staff)', () => {
    expect(fails(create, body({ items: [] }))).toStrictEqual(['items:too_small']);
    const six = Array.from({ length: 6 }, () => ({ service_id: ID }));
    expect(create.safeParse(body({ items: six })).success).toBe(true);
    const many = Array.from({ length: 60 }, () => ({ service_id: ID, service_variant_id: ID }));
    expect(create.safeParse(body({ items: many })).success).toBe(true);
  });

  it('keeps a null or absent service_variant_id and refuses a malformed id', () => {
    expect(
      create.parse(body({ items: [{ service_id: ID, service_variant_id: null }] })).items,
    ).toStrictEqual([{ service_id: ID, service_variant_id: null }]);
    expect(fails(create, body({ items: [{ service_id: 'x' }] }))).toStrictEqual([
      'items.0.service_id:invalid_format',
    ]);
  });

  it('the phone has at most 50 characters as typed, after trimming', () => {
    expect(create.safeParse(body({ phone: `0${'9'.repeat(49)}` })).success).toBe(true);
    expect(create.parse(body({ phone: '  09 7712 3456  ' })).phone).toBe('09 7712 3456');
    expect(fails(create, body({ phone: `0${'9'.repeat(50)}` }))).toStrictEqual(['phone:too_big']);
  });

  it('Scenario: Name too long — 255 characters pass, 256 name customer_name; a blank one is too small', () => {
    expect(create.safeParse(body({ customer_name: 'x'.repeat(255) })).success).toBe(true);
    expect(fails(create, body({ customer_name: 'x'.repeat(256) }))).toStrictEqual([
      'customer_name:too_big',
    ]);
    expect(fails(create, body({ customer_name: '   ' }))).toStrictEqual([
      'customer_name:too_small',
    ]);
    expect(create.parse(body({ customer_name: "  Ma Su's son " })).customer_name).toBe(
      "Ma Su's son",
    );
  });

  it('expected_total_amount is optional, null, or a whole non-negative number', () => {
    expect(create.safeParse(body({ expected_total_amount: 8000 })).success).toBe(true);
    expect(create.safeParse(body({ expected_total_amount: null })).success).toBe(true);
    expect(create.safeParse(body({ expected_total_amount: 0 })).success).toBe(true);
    expect(fails(create, body({ expected_total_amount: -1 }))).toStrictEqual([
      'expected_total_amount:too_small',
    ]);
    expect(fails(create, body({ expected_total_amount: 80.5 }))).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
  });

  it('starts_at needs its offset; an unknown member is stripped', () => {
    expect(fails(create, body({ starts_at: '2026-10-05T14:00:00' }))).toStrictEqual([
      'starts_at:invalid_format',
    ]);
    expect(create.parse(body({ channel: 1, created_by_user_id: ID }))).not.toHaveProperty(
      'channel',
    );
  });

  it('location_type is 1 or 2', () => {
    expect(fails(create, body({ location_type: 3 }))).toStrictEqual([
      'location_type:invalid_value',
    ]);
  });
});

describe('bookingCreateSchema — the address texts (owner SB3 · D-BKG-22)', () => {
  const home = (change: Record<string, unknown>) => body({ location_type: HOME, ...change });

  it('Scenario: Address length at the limit and past it — 1,000 pass, 1,001 are too_big on the member', () => {
    expect(create.safeParse(home({ home_address: 'x'.repeat(1000) })).success).toBe(true);
    expect(fails(create, home({ home_address: 'x'.repeat(1001) }))).toStrictEqual([
      'home_address:too_big',
    ]);
    expect(
      create.safeParse(home({ home_address: 'a', home_address_note: 'y'.repeat(1000) })).success,
    ).toBe(true);
    expect(
      fails(create, home({ home_address: 'a', home_address_note: 'y'.repeat(1001) })),
    ).toStrictEqual(['home_address_note:too_big']);
  });

  it('counts the length after trimming', () => {
    const padded = ` ${'x'.repeat(1000)} `;
    expect(create.parse(home({ home_address: padded })).home_address).toBe('x'.repeat(1000));
  });

  it('Scenario: Home without an address — a blank or absent address passes the schema (the domain answers 422)', () => {
    expect(create.parse(home({ home_address: '  ' })).home_address).toBe('');
    expect(create.safeParse(home({})).success).toBe(true);
    expect(create.safeParse(home({ home_address: null })).success).toBe(true);
  });

  it('Scenario: Shop with an address — BRANCH with a home_address names home_address', () => {
    expect(fails(create, body({ home_address: 'No. 5, Test Road, Yangon' }))).toStrictEqual([
      'home_address:custom',
    ]);
    expect(fails(create, body({ home_address: '  ' }))).toStrictEqual(['home_address:custom']);
  });

  it('a note alone on a BRANCH booking is refused on the note; null members count as none', () => {
    expect(fails(create, body({ home_address_note: 'Second floor' }))).toStrictEqual([
      'home_address_note:custom',
    ]);
    expect(create.safeParse(body({ home_address: null, home_address_note: null })).success).toBe(
      true,
    );
  });
});

describe('bookingDetailsUpdateSchema (P3.BKG.06 · API-IDEM-04)', () => {
  const AT_MS = '2026-10-05T10:00:00.123+06:30';

  it('needs expected_updated_at with its offset; every other member is optional', () => {
    expect(details.parse({ expected_updated_at: AT_MS })).toStrictEqual({
      expected_updated_at: AT_MS,
    });
    expect(fails(details, {})).toStrictEqual(['expected_updated_at:invalid_type']);
    expect(fails(details, { expected_updated_at: '2026-10-05T10:00:00' })).toStrictEqual([
      'expected_updated_at:invalid_format',
    ]);
  });

  it('Scenario: a sent phone is ignored — it is stripped, never refused', () => {
    expect(
      details.parse({ expected_updated_at: AT_MS, phone: '09 1', customer_name: 'Ko Phyo' }),
    ).toStrictEqual({
      expected_updated_at: AT_MS,
      customer_name: 'Ko Phyo',
    });
  });

  it('bounds the name at 255 and the texts at 1,000 after trimming', () => {
    expect(
      fails(details, { expected_updated_at: AT_MS, customer_name: 'x'.repeat(256) }),
    ).toStrictEqual(['customer_name:too_big']);
    expect(
      fails(details, { expected_updated_at: AT_MS, home_address: 'x'.repeat(1001) }),
    ).toStrictEqual(['home_address:too_big']);
    expect(details.safeParse({ expected_updated_at: AT_MS, home_address_note: null }).success).toBe(
      true,
    );
  });
});

describe('myBookingsQuerySchema (P3.BKG.03)', () => {
  it('has no default: absent members stay absent', () => {
    expect(myQuery.parse({})).toStrictEqual({});
  });

  it('reads dates and a repeatable status as codes', () => {
    expect(myQuery.parse({ from: '2026-10-06', to: '2026-10-06', status: '0' })).toStrictEqual({
      from: '2026-10-06',
      to: '2026-10-06',
      status: [BookingStatus.CANCELLED],
    });
    expect(myQuery.parse({ status: ['1', '2'] }).status).toStrictEqual([
      BookingStatus.BOOKED,
      BookingStatus.STARTED,
    ]);
  });

  it('refuses a malformed date, a blank status and a status that is not a booking status', () => {
    expect(fails(myQuery, { from: '06/10/2026' })).toStrictEqual(['from:invalid_format']);
    expect(myQuery.safeParse({ status: '' }).success).toBe(false);
    expect(myQuery.safeParse({ status: '4' }).success).toBe(false);
  });
});

describe('the Booking answer (OpenAPI `Booking`, `BookingCreated`)', () => {
  const item = {
    id: ID,
    sort_order: 1,
    service: { id: ID, name_mm: 'ဆံပင်ညှပ်', name_en: 'Haircut' },
    service_variant_id: null,
    variant_label_mm: null,
    variant_label_en: null,
    unit_price_amount: 10000,
    duration_minutes: 30,
    buffer_minutes: 0,
  };
  const booking = {
    id: ID,
    branch_id: ID,
    business_date: '2026-10-05',
    status: BookingStatus.BOOKED,
    channel: BookingChannel.STAFF,
    created_by: { user_id: ID, display_name: 'Ma Hnin' },
    customer: { id: ID, name: 'Ma Su', phone: '+959771234567', status: 1 },
    customer_name: 'Ma Su',
    booked_employee: { id: ID, display_name: 'Ko Aung' },
    location_type: BRANCH,
    home_address: null,
    home_address_note: null,
    transport_fee_amount: null,
    starts_at: AT,
    ends_at: '2026-10-05T14:30:00+06:30',
    block_starts_at: AT,
    block_ends_at: '2026-10-05T14:30:00+06:30',
    items: [item],
    subtotal_amount: 10000,
    total_amount: 10000,
    duration_minutes: 30,
    cancel: null,
    visit_id: null,
    noshow: null,
    created_at: '2026-10-05T09:30:00+06:30',
    updated_at: '2026-10-05T09:30:00+06:30',
  };

  it('accepts a created booking with its manage_url and warnings', () => {
    expect(bookingSchema.safeParse(booking).success).toBe(true);
    const created = {
      ...booking,
      manage_url: `https://point.test/booking/${T1}`,
      warnings: [{ code: 'customer_has_upcoming_booking', params: { starts_at: AT } }],
    };
    expect(bookingCreatedSchema.safeParse(created).success).toBe(true);
    expect(bookingCreatedSchema.safeParse({ ...created, manage_url: 'not a url' }).success).toBe(
      false,
    );
    expect(bookingCreatedSchema.safeParse(booking).success).toBe(false);
  });

  it('refuses a member the answer does not define and a status that is not a booking status', () => {
    expect(bookingSchema.safeParse({ ...booking, manage_token_hash: 'x' }).success).toBe(false);
    expect(bookingSchema.safeParse({ ...booking, status: 4 }).success).toBe(false);
    expect(bookingSchema.safeParse({ ...booking, channel: 3 }).success).toBe(false);
  });

  it('bounds an item: duration ≥ 1, buffer 0 – 120, a whole non-negative price', () => {
    expect(bookingItemSchema.safeParse(item).success).toBe(true);
    expect(bookingItemSchema.safeParse({ ...item, buffer_minutes: 120 }).success).toBe(true);
    expect(bookingItemSchema.safeParse({ ...item, buffer_minutes: 121 }).success).toBe(false);
    expect(bookingItemSchema.safeParse({ ...item, duration_minutes: 0 }).success).toBe(false);
    expect(bookingItemSchema.safeParse({ ...item, unit_price_amount: -1 }).success).toBe(false);
  });

  it('describes a cancel block with its actor', () => {
    const cancel = {
      cancelled_at: AT,
      reason: { id: ID, name_mm: 'x', name_en: null, system_code: 1 },
      note: null,
      actor: BookingCancelActor.SYSTEM,
      by_user: null,
    };
    expect(bookingCancelInfoSchema.safeParse(cancel).success).toBe(true);
    expect(bookingCancelInfoSchema.safeParse({ ...cancel, actor: 4 }).success).toBe(false);
  });
});

// add-booking-reschedule-cancel task 1.2 — the P3.BKG.07 / 08 / 09 / 11 / 12 schemas (OpenAPI `RescheduleRequest`,
// `CancelRequest` · design D3 · D5 · RC-1 ★ · API-ERR-03).
const ID2 = '0199b2a4-6c00-7000-8000-000000000002';
const UPDATED = '2026-10-05T09:30:00.123+06:30';
const move = (change: Record<string, unknown> = {}) => ({
  starts_at: AT,
  expected_updated_at: UPDATED,
  ...change,
});

describe('rescheduleRequestSchema — the body (P3.BKG.07 / 08)', () => {
  it('Scenario: starts_at and expected_updated_at are enough; items omitted means every item kept', () => {
    const parsed = reschedule.parse(move());
    expect(parsed.items).toBeUndefined();
  });

  it('Scenario: No expected_updated_at names it', () => {
    expect(fails(reschedule, { starts_at: AT })).toStrictEqual([
      'expected_updated_at:invalid_type',
    ]);
  });

  it('Scenario: An empty item list is too_small on items', () => {
    expect(fails(reschedule, move({ items: [] }))).toStrictEqual(['items:too_small']);
  });

  it('Scenario: The same booking_item_id twice is one issue on the second place', () => {
    const items = [
      { booking_item_id: ID, service_id: ID },
      { booking_item_id: ID, service_id: ID2 },
    ];
    expect(fails(reschedule, move({ items }))).toStrictEqual(['items.1.booking_item_id:custom']);
  });

  it('Scenario: Added items (no id) may repeat a service', () => {
    const items = [
      { service_id: ID },
      { service_id: ID },
      { booking_item_id: null, service_id: ID },
    ];
    expect(reschedule.safeParse(move({ items })).success).toBe(true);
  });

  it('Scenario: A branch, a customer or a phone is stripped — a reschedule never changes them', () => {
    const parsed = reschedule.parse(move({ branch_id: ID, customer_id: ID, phone: '09 1' }));
    expect(parsed).not.toHaveProperty('branch_id');
    expect(parsed).not.toHaveProperty('customer_id');
    expect(parsed).not.toHaveProperty('phone');
  });

  it('Scenario: An address on a request that says BRANCH is refused on that member', () => {
    expect(fails(reschedule, move({ location_type: BRANCH, home_address: 'No. 5' }))).toStrictEqual(
      ['home_address:custom'],
    );
    expect(
      fails(reschedule, move({ location_type: BRANCH, home_address_note: 'blue gate' })),
    ).toStrictEqual(['home_address_note:custom']);
    expect(reschedule.safeParse(move({ location_type: BRANCH, home_address: null })).success).toBe(
      true,
    );
  });

  it('Scenario: HOME takes the address and the note (≤ 1,000 characters)', () => {
    expect(
      reschedule.safeParse(move({ location_type: HOME, home_address: 'No. 5, Test Lane' })).success,
    ).toBe(true);
    expect(fails(reschedule, move({ home_address: 'x'.repeat(1_001) }))).toStrictEqual([
      'home_address:too_big',
    ]);
  });

  it('Scenario: expected_total_amount is a whole kyat ≥ 0 or null', () => {
    expect(reschedule.safeParse(move({ expected_total_amount: 8000 })).success).toBe(true);
    expect(reschedule.safeParse(move({ expected_total_amount: null })).success).toBe(true);
    expect(fails(reschedule, move({ expected_total_amount: 8000.5 }))).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
    expect(fails(reschedule, move({ expected_total_amount: -1 }))).toStrictEqual([
      'expected_total_amount:too_small',
    ]);
  });
});

describe('cancelRequestSchema — the body (P3.BKG.09 · API-DATA-11)', () => {
  it('Scenario: No reason names reason_id', () => {
    expect(fails(cancel, {})).toStrictEqual(['reason_id:invalid_type']);
  });

  it('Scenario: A note of 1,000 passes, 1,001 is too_big with the maximum', () => {
    expect(cancel.safeParse({ reason_id: ID, note: 'x'.repeat(1_000) }).success).toBe(true);
    const long = cancel.safeParse({ reason_id: ID, note: 'x'.repeat(1_001) });
    expect(long.success).toBe(false);
    expect(long.error?.issues[0]).toMatchObject({
      code: 'too_big',
      maximum: 1_000,
      path: ['note'],
    });
  });

  it('Scenario: A null or missing note is allowed (the domain checks requires_note)', () => {
    expect(cancel.safeParse({ reason_id: ID, note: null }).success).toBe(true);
    expect(cancel.safeParse({ reason_id: ID }).success).toBe(true);
  });
});

describe('rescheduleDatesQuerySchema / rescheduleSlotsQuerySchema — P3.BKG.11 / 12', () => {
  it('Scenario: neither keep nor item is allowed — every item is kept (RC-1 ★)', () => {
    const parsed = slotsQuery.parse({ date: '2026-10-05' });
    expect([parsed.keep, parsed.item]).toStrictEqual([[], []]);
    expect(parsed.employee_id).toBeUndefined();
    expect(parsed.location_type).toBeUndefined();
  });

  it('Scenario: keep and item repeat; one value is a list of one', () => {
    const parsed = slotsQuery.parse({
      date: '2026-10-05',
      keep: [ID, ID2],
      item: `${ID}:${ID2}`,
    });
    expect(parsed.keep).toStrictEqual([ID, ID2]);
    expect(parsed.item).toStrictEqual([`${ID}:${ID2}`]);
  });

  it('Scenario: a keep that is no uuid, an item off the pattern and a missing date are refused', () => {
    expect(fails(slotsQuery, { date: '2026-10-05', keep: 'x' })).toStrictEqual([
      'keep.0:invalid_format',
    ]);
    expect(fails(slotsQuery, { date: '2026-10-05', item: 'x' })).toStrictEqual([
      'item.0:invalid_format',
    ]);
    expect(fails(slotsQuery, {})).toStrictEqual(['date:invalid_type']);
  });

  it('Scenario: location_type reads digits and takes 1 or 2 only', () => {
    expect(slotsQuery.parse({ date: '2026-10-05', location_type: '2' }).location_type).toBe(HOME);
    expect(slotsQuery.safeParse({ date: '2026-10-05', location_type: '3' }).success).toBe(false);
  });

  it('Scenario: the date strip refuses to before from', () => {
    expect(datesQuery.safeParse({ from: '2026-10-05', to: '2026-10-19' }).success).toBe(true);
    expect(fails(datesQuery, { from: '2026-10-06', to: '2026-10-05' })).toStrictEqual([
      'to:custom',
    ]);
  });
});
