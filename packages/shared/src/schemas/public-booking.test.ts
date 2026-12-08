import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { PUBLIC_ARRAY_MAX } from '../constants/limits.js';
import { BookingStatus, LocationType } from '../constants/status.js';
import { normalizePhone } from '../phone/phone.js';
import {
  PublicBookingLimits,
  maskPhonePublic,
  publicAvailabilityDatesQuerySchema as datesQuery,
  publicAvailabilityNextQuerySchema as nextQuery,
  publicAvailabilitySlotsQuerySchema as slotsQuery,
  publicBookingCreateSchema as create,
  publicBookingCreatedSchema,
  publicBookingOptionsSchema,
  publicBookingSchema,
  publicAvailabilityDatesSchema,
  publicAvailabilitySlotsSchema,
  publicOptionsQuerySchema as optionsQuery,
  publicQuoteRequestSchema as quote,
  publicQuoteSchema,
} from './public-booking.js';

// add-public-booking-modal tasks 3.1 – 3.3 — the P3.PUB.01 – 07 schemas at each bound (OpenAPI Part 3 ·
// owner PB1 ★ · PB7 ★ · PB-A (c) = A · PB-F = A), the never-list of API-PUB-02 and the public phone mask.

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const ID = '0199b2a4-6c00-7000-8000-000000000001';
const T2 = 'B'.repeat(43);
const AT = '2026-10-05T15:00:00+06:30';

const body = (change: Record<string, unknown> = {}) => ({
  captcha_token: 'cf-ok',
  website: '',
  manage_token: T2,
  branch: 'B3',
  location_type: LocationType.BRANCH,
  employee_id: ID,
  starts_at: AT,
  items: [{ service_id: ID }],
  name: 'Ma Hla',
  phone: '09 4600 3344',
  expected_total_amount: 8_000,
  ...change,
});

describe('PublicBookingCreate (task 3.1)', () => {
  it('reads Ma Hla’s create', () => {
    expect(create.safeParse(body()).success).toBe(true);
  });

  it('trims the name and refuses a blank one or one over 255 characters', () => {
    expect(create.parse(body({ name: '  Ma Hla  ' })).name).toBe('Ma Hla');
    expect(create.safeParse(body({ name: 'x'.repeat(255) })).success).toBe(true);
    expect(fails(create, body({ name: 'x'.repeat(256) }))).toStrictEqual(['name:too_big']);
    expect(fails(create, body({ name: '   ' }))).toStrictEqual(['name:too_small']);
  });

  it('bounds the captcha token at 1 – 2,048 characters', () => {
    const captchaMax = PublicBookingLimits.CAPTCHA_TOKEN_MAX;
    expect(create.safeParse(body({ captcha_token: 'c'.repeat(captchaMax) })).success).toBe(true);
    expect(fails(create, body({ captcha_token: 'c'.repeat(captchaMax + 1) }))).toStrictEqual([
      'captcha_token:too_big',
    ]);
    expect(fails(create, body({ captcha_token: '' }))).toStrictEqual(['captcha_token:too_small']);
    expect(fails(create, body({ captcha_token: undefined }))).toStrictEqual([
      'captcha_token:invalid_type',
    ]);
  });

  it('bounds the honeypot at 1,000 characters (a filled one is the bot check’s answer)', () => {
    const honeypotMax = PublicBookingLimits.HONEYPOT_MAX;
    expect(create.safeParse(body({ website: 'w'.repeat(honeypotMax) })).success).toBe(true);
    expect(fails(create, body({ website: 'w'.repeat(honeypotMax + 1) }))).toStrictEqual([
      'website:too_big',
    ]);
    expect(create.safeParse(body({ website: undefined })).success).toBe(true);
  });

  it('bounds items at 1 – 100', () => {
    const items = (n: number) => Array.from({ length: n }, () => ({ service_id: ID }));
    expect(create.safeParse(body({ items: items(PUBLIC_ARRAY_MAX) })).success).toBe(true);
    expect(fails(create, body({ items: items(PUBLIC_ARRAY_MAX + 1) }))).toStrictEqual([
      'items:too_big',
    ]);
    expect(fails(create, body({ items: [] }))).toStrictEqual(['items:too_small']);
  });

  it('keeps a phone of up to 50 characters as typed and refuses a longer one', () => {
    expect(create.parse(body({ phone: ` ${'9'.repeat(48)} ` })).phone).toBe('9'.repeat(48));
    expect(fails(create, body({ phone: '9'.repeat(51) }))).toStrictEqual(['phone:too_big']);
  });

  it('needs the total as a whole number of kyats, 0 or more (owner PB1 ★)', () => {
    expect(create.safeParse(body({ expected_total_amount: 0 })).success).toBe(true);
    expect(fails(create, body({ expected_total_amount: undefined }))).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
    expect(fails(create, body({ expected_total_amount: -1 }))).toStrictEqual([
      'expected_total_amount:too_small',
    ]);
    expect(fails(create, body({ expected_total_amount: 8_000.5 }))).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
    expect(fails(create, body({ expected_total_amount: '8000' }))).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
  });

  it('checks the token, the branch code and the location', () => {
    expect(fails(create, body({ manage_token: 'B'.repeat(42) }))).toStrictEqual([
      'manage_token:invalid_format',
    ]);
    expect(fails(create, body({ branch: 'B3!' }))).toStrictEqual(['branch:invalid_format']);
    expect(fails(create, body({ branch: 'B'.repeat(11) }))).toStrictEqual([
      'branch:invalid_format',
    ]);
    expect(fails(create, body({ location_type: 3 }))).toStrictEqual([
      'location_type:invalid_value',
    ]);
  });

  it('bounds the addresses at 1,000 after trimming and refuses one on a BRANCH booking', () => {
    const home = { location_type: LocationType.HOME };
    expect(
      create.safeParse(body({ ...home, home_address: ` ${'a'.repeat(1_000)} ` })).success,
    ).toBe(true);
    expect(fails(create, body({ ...home, home_address: 'a'.repeat(1_001) }))).toStrictEqual([
      'home_address:too_big',
    ]);
    expect(fails(create, body({ home_address: 'No. 4' }))).toStrictEqual(['home_address:custom']);
    expect(fails(create, body({ home_address_note: 'Gate' }))).toStrictEqual([
      'home_address_note:custom',
    ]);
    expect(create.safeParse(body({ home_address: null, home_address_note: null })).success).toBe(
      true,
    );
  });

  it('strips an unknown member', () => {
    expect(create.parse(body({ customer_id: ID }))).not.toHaveProperty('customer_id');
  });
});

describe('the query schemas of the lookups (task 3.1)', () => {
  const items = (n: number) => Array.from({ length: n }, () => `${ID}:${ID}`);

  it('reads the options query with BRANCH as the default location', () => {
    expect(optionsQuery.parse({ branch: 'B3' })).toStrictEqual({
      branch: 'B3',
      location_type: LocationType.BRANCH,
    });
    expect(optionsQuery.parse({ branch: 'B3', location_type: '2' }).location_type).toBe(
      LocationType.HOME,
    );
    expect(fails(optionsQuery, { branch: '' })).toStrictEqual(['branch:invalid_format']);
  });

  it('reads one `item` as a list of one and bounds the list at 100', () => {
    expect(datesQuery.parse({ branch: 'B3', item: ID }).item).toStrictEqual([ID]);
    expect(datesQuery.safeParse({ branch: 'B3', item: items(PUBLIC_ARRAY_MAX) }).success).toBe(
      true,
    );
    expect(fails(datesQuery, { branch: 'B3', item: items(PUBLIC_ARRAY_MAX + 1) })).toStrictEqual([
      'item:too_big',
    ]);
    expect(fails(slotsQuery, { branch: 'B3', date: '2026-10-05' })).toStrictEqual([
      'item:too_small',
    ]);
    expect(
      fails(slotsQuery, { branch: 'B3', item: 'not-an-item', date: '2026-10-05' }),
    ).toStrictEqual(['item.0:invalid_format']);
  });

  it('reads `employee_id` once on dates and slots, and repeatedly on next (at most 100)', () => {
    expect(datesQuery.parse({ branch: 'B3', item: ID, employee_id: ID }).employee_id).toBe(ID);
    expect(nextQuery.parse({ branch: 'B3', item: ID, employee_id: ID }).employee_id).toStrictEqual([
      ID,
    ]);
    expect(nextQuery.parse({ branch: 'B3', item: ID }).employee_id).toStrictEqual([]);
    const ids = Array.from({ length: PUBLIC_ARRAY_MAX + 1 }, () => ID);
    expect(fails(nextQuery, { branch: 'B3', item: ID, employee_id: ids })).toStrictEqual([
      'employee_id:too_big',
    ]);
  });

  it('needs a date for the slots', () => {
    expect(fails(slotsQuery, { branch: 'B3', item: ID })).toStrictEqual(['date:invalid_type']);
  });
});

describe('PublicQuoteRequest (task 3.1)', () => {
  const request = (change: Record<string, unknown> = {}) => ({
    branch: 'B3',
    location_type: LocationType.BRANCH,
    date: '2026-10-05',
    employee_id: ID,
    items: [{ service_id: ID }],
    ...change,
  });

  it('reads a request with or without an employee', () => {
    expect(quote.safeParse(request()).success).toBe(true);
    expect(quote.safeParse(request({ employee_id: null })).success).toBe(true);
    expect(quote.safeParse(request({ employee_id: undefined })).success).toBe(true);
  });

  it('bounds items at 1 – 100', () => {
    const many = (n: number) => Array.from({ length: n }, () => ({ service_id: ID }));
    expect(quote.safeParse(request({ items: many(PUBLIC_ARRAY_MAX) })).success).toBe(true);
    expect(fails(quote, request({ items: many(PUBLIC_ARRAY_MAX + 1) }))).toStrictEqual([
      'items:too_big',
    ]);
    expect(fails(quote, request({ items: [] }))).toStrictEqual(['items:too_small']);
  });
});

// task 3.2 — API-PUB-02's never-list: the public answers hold no customer, phone, user, creator or block member.
const NEVER = [
  'customer',
  'customer_name',
  'phone',
  'phone_normalized',
  'email',
  'user_id',
  'created_by',
  'block_starts_at',
  'block_ends_at',
  'buffer_minutes',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Every member name an answer schema (strict objects) can carry, at any depth. The `branch` object is not walked: it is
 * the branch's own public contact (`phone` of the shop), which API-PUB-02 shows on every public page.
 */
function memberNames(schema: z.ZodType): string[] {
  const names: string[] = [];
  const walk = (node: unknown): void => {
    if (!isRecord(node)) return;
    const def = node['def'];
    if (!isRecord(def)) return;
    const shape = def['shape'];
    if (isRecord(shape)) {
      for (const [key, child] of Object.entries(shape)) {
        names.push(key);
        if (key !== 'branch') walk(child);
      }
    }
    for (const key of ['element', 'innerType', 'in', 'out', 'left', 'right']) walk(def[key]);
    const options = def['options'];
    if (Array.isArray(options)) for (const option of options) walk(option);
  };
  walk(schema);
  return names;
}

describe('the public answers (task 3.2 · API-PUB-02)', () => {
  const answers = {
    PublicBookingOptions: publicBookingOptionsSchema,
    PublicAvailabilityDates: publicAvailabilityDatesSchema,
    PublicAvailabilitySlots: publicAvailabilitySlotsSchema,
    PublicQuote: publicQuoteSchema,
    PublicBooking: publicBookingSchema,
    PublicBookingCreated: publicBookingCreatedSchema,
  };

  it.each(Object.entries(answers))('%s has no member of the never-list', (_name, schema) => {
    const names = memberNames(schema);
    expect(names.length).toBeGreaterThan(3);
    for (const never of NEVER) expect(names).not.toContain(never);
  });

  it('PublicBooking names the barber as `employee` and the phone only as `phone_masked`', () => {
    const names = memberNames(publicBookingSchema);
    expect(names).toContain('employee');
    expect(names).toContain('phone_masked');
    expect(names).not.toContain('booked_employee');
  });

  const booking = {
    status: BookingStatus.BOOKED,
    branch: {
      code: 'B3',
      name_mm: 'Point 3.0',
      name_en: null,
      address_mm: null,
      address_en: null,
      phone: null,
      map_url: null,
    },
    location_type: LocationType.BRANCH,
    home_address: null,
    home_address_note: null,
    employee: { id: ID, name_mm: 'Ko Min', name_en: null, photo_url: null },
    starts_at: AT,
    ends_at: '2026-10-05T15:30:00+06:30',
    business_date: '2026-10-05',
    items: [],
    transport_fee_amount: null,
    subtotal_amount: 8_000,
    total_amount: 8_000,
    duration_minutes: 30,
    phone_masked: '09•••••344',
    can_change: true,
    change_deadline_at: '2026-10-05T13:00:00+06:30',
    updated_at: '2026-10-05T10:00:00+06:30',
  };

  it('is strict: a member outside the shape is refused', () => {
    expect(publicBookingSchema.safeParse(booking).success).toBe(true);
    expect(publicBookingSchema.safeParse({ ...booking, customer_name: 'Ma Hla' }).success).toBe(
      false,
    );
    expect(publicBookingSchema.safeParse({ ...booking, block_starts_at: AT }).success).toBe(false);
  });

  it('reads the cancel block of OpenAPI `cancelled`', () => {
    const cancelled = { at: AT, actor: 1, reason_name_mm: 'Cancelled', reason_name_en: null };
    expect(publicBookingSchema.safeParse({ ...booking, cancelled }).success).toBe(true);
    expect(publicBookingSchema.safeParse({ ...booking, cancelled: null }).success).toBe(true);
  });
});

// task 3.3 — API-DATA-06 · owner PB-F = A.
describe('maskPhonePublic (task 3.3)', () => {
  it('masks a Myanmar mobile number to 09 and the last three digits', () => {
    expect(maskPhonePublic('+95946003344')).toBe('09•••••344');
  });

  it('is empty for a number from abroad', () => {
    expect(maskPhonePublic('+66812345678')).toBe('');
  });

  it('reads Ma Hla’s typed number through the normaliser', () => {
    const normalised = normalizePhone('09 4600 3344');
    expect(normalised).toBe('+95946003344');
    expect(maskPhonePublic('+95946003344')).toBe('09•••••344');
  });
});
