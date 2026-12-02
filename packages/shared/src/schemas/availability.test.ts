import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { FIXTURE_IDS } from '../testing/fixture-ids.js';
import type { Slot } from '../shapes.js';
import {
  type AvailabilitySlot,
  availabilityDatesQuerySchema,
  availabilityDatesSchema,
  availabilityNextQuerySchema,
  availabilityNextSchema,
  availabilitySlotsQuerySchema,
  availabilitySlotsSchema,
} from './availability.js';
import { CATALOGUE_CODE_PREFIX } from './catalogue-code.js';

// add-availability-lookup task 1.2 — the query schemas of P2.AVL.01 – 03 and their DTOs (API Part 2 v1.6 ·
// API-ERR-03 · proposal reading 10 · spec "Availability items are validated as the quote validates them"
// and "The window"): no item, a malformed item, `from` after `to` → on `to`. Query values are strings,
// as the HTTP layer hands them over. Fixture values: spec-fixtures §2 (Ko Aung E004, Ko Min E005) and §3.
const B3 = FIXTURE_IDS.branches.B3;
const KO_AUNG = FIXTURE_IDS.employees.E004;
const KO_MIN = FIXTURE_IDS.employees.E005;
const HAIRCUT = FIXTURE_IDS.services.HAIRCUT;
const HAIR_COLOUR = FIXTURE_IDS.services.HAIR_COLOUR;
const VARIANT = '0196a2c0-0000-7000-8000-0000000000a1';

/** The `errors[]` of a schema failure: the catalogue code or the Zod issue name, at the field. */
function fieldErrorsOf(schema: z.ZodType, value: unknown): { field: string; code: string }[] {
  const result = schema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.map((issue) => ({
    field: issue.path.join('.'),
    code: issue.message.startsWith(CATALOGUE_CODE_PREFIX)
      ? issue.message.slice(CATALOGUE_CODE_PREFIX.length)
      : issue.code,
  }));
}

describe('add-availability-lookup · scheduling · Availability items are validated as the quote validates them', () => {
  it('Scenario: No item — the dates, the slots and the next lookups refuse a query without one', () => {
    const base = { branch_id: B3 };
    expect(fieldErrorsOf(availabilityDatesQuerySchema, base)).toStrictEqual([
      { field: 'item', code: 'too_small' },
    ]);
    expect(
      fieldErrorsOf(availabilitySlotsQuerySchema, { ...base, date: '2026-10-06' }),
    ).toStrictEqual([{ field: 'item', code: 'too_small' }]);
    expect(fieldErrorsOf(availabilityNextQuerySchema, base)).toStrictEqual([
      { field: 'item', code: 'too_small' },
    ]);
  });

  it('a malformed item is refused on its index; one item arrives as a string, several as a list', () => {
    expect(
      fieldErrorsOf(availabilityDatesQuerySchema, {
        branch_id: B3,
        item: [HAIRCUT, 'haircut', `${HAIRCUT}:`],
      }),
    ).toStrictEqual([
      { field: 'item.1', code: 'invalid_format' },
      { field: 'item.2', code: 'invalid_format' },
    ]);
    expect(availabilityDatesQuerySchema.parse({ branch_id: B3, item: HAIRCUT }).item).toStrictEqual(
      [HAIRCUT],
    );
    expect(
      availabilityDatesQuerySchema.parse({
        branch_id: B3,
        item: [HAIRCUT, `${HAIR_COLOUR}:${VARIANT}`],
      }).item,
    ).toStrictEqual([HAIRCUT, `${HAIR_COLOUR}:${VARIANT}`]);
  });

  it('an item listed twice stays twice (proposal reading 11)', () => {
    expect(
      availabilitySlotsQuerySchema.parse({
        branch_id: B3,
        item: [HAIRCUT, HAIRCUT],
        date: '2026-10-06',
      }).item,
    ).toStrictEqual([HAIRCUT, HAIRCUT]);
  });
});

describe('add-availability-lookup · scheduling · The query members of P2.AVL.01 – 03', () => {
  it('location_type reads digits, defaults to 1 and refuses 0 and 3', () => {
    const query = (location?: string) => ({
      branch_id: B3,
      item: HAIRCUT,
      ...(location === undefined ? {} : { location_type: location }),
    });
    expect(availabilityDatesQuerySchema.parse(query()).location_type).toBe(1);
    expect(availabilityDatesQuerySchema.parse(query('1')).location_type).toBe(1);
    expect(availabilityDatesQuerySchema.parse(query('2')).location_type).toBe(2);
    expect(fieldErrorsOf(availabilityDatesQuerySchema, query('0'))).toStrictEqual([
      { field: 'location_type', code: 'invalid_value' },
    ]);
    expect(fieldErrorsOf(availabilityDatesQuerySchema, query('3'))).toStrictEqual([
      { field: 'location_type', code: 'invalid_value' },
    ]);
  });

  it('branch_id, employee_id and exclude_booking_id are UUIDs; date is a calendar date', () => {
    expect(
      fieldErrorsOf(availabilitySlotsQuerySchema, {
        branch_id: 'B3',
        item: HAIRCUT,
        employee_id: 'Ko Min',
        exclude_booking_id: '1',
        date: '2026-10-32',
      }),
    ).toStrictEqual([
      { field: 'branch_id', code: 'invalid_format' },
      { field: 'employee_id', code: 'invalid_format' },
      { field: 'date', code: 'invalid_format' },
      { field: 'exclude_booking_id', code: 'invalid_format' },
    ]);
  });

  it('the slots lookup needs a date', () => {
    expect(
      fieldErrorsOf(availabilitySlotsQuerySchema, { branch_id: B3, item: HAIRCUT }),
    ).toStrictEqual([{ field: 'date', code: 'invalid_type' }]);
  });

  it('P2.AVL.03 takes employee_id repeatable: none → [], one → [id], two → both in request order', () => {
    const query = { branch_id: B3, item: HAIRCUT };
    expect(availabilityNextQuerySchema.parse(query).employee_id).toStrictEqual([]);
    expect(
      availabilityNextQuerySchema.parse({ ...query, employee_id: KO_MIN }).employee_id,
    ).toStrictEqual([KO_MIN]);
    expect(
      availabilityNextQuerySchema.parse({ ...query, employee_id: [KO_MIN, KO_AUNG] }).employee_id,
    ).toStrictEqual([KO_MIN, KO_AUNG]);
  });
});

describe('add-availability-lookup · scheduling · from after to is refused on to', () => {
  const dates = (from?: string, to?: string) => ({
    branch_id: B3,
    item: HAIRCUT,
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  });

  it('Scenario: from after to → end_before_start on `to`', () => {
    expect(
      fieldErrorsOf(availabilityDatesQuerySchema, dates('2026-10-07', '2026-10-06')),
    ).toStrictEqual([{ field: 'to', code: 'end_before_start' }]);
  });

  it('from on to passes; either one alone, or none, passes (the window fills the rest)', () => {
    expect(
      fieldErrorsOf(availabilityDatesQuerySchema, dates('2026-10-06', '2026-10-06')),
    ).toStrictEqual([]);
    expect(fieldErrorsOf(availabilityDatesQuerySchema, dates('2026-10-06'))).toStrictEqual([]);
    expect(
      fieldErrorsOf(availabilityDatesQuerySchema, dates(undefined, '2026-10-19')),
    ).toStrictEqual([]);
    expect(fieldErrorsOf(availabilityDatesQuerySchema, dates())).toStrictEqual([]);
  });

  it('the window bounds are not a schema rule — 20/Oct passes here and is the function’s 422 outside_window', () => {
    expect(
      fieldErrorsOf(availabilityDatesQuerySchema, dates('2026-10-04', '2026-10-20')),
    ).toStrictEqual([]);
  });
});

describe('add-availability-lookup · scheduling · The response DTOs (OpenAPI Part 2 v1.6)', () => {
  const strip = {
    branch_id: B3,
    window: { from: '2026-10-05', to: '2026-10-19' },
    no_eligible_employee: false,
    dates: [
      { date: '2026-10-05', state: 'available', first_slot_at: '2026-10-05T10:15:00+06:30' },
      { date: '2026-10-11', state: 'full', first_slot_at: null },
      {
        date: '2026-10-12',
        state: 'closed',
        closure_notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
        closure_notice_en: 'Closed (test)',
      },
    ],
    next_available_at: '2026-10-05T10:15:00+06:30',
  };

  it('AvailabilityDates takes the strip with a closed date, a full date and a null next start', () => {
    expect(availabilityDatesSchema.parse(strip)).toStrictEqual(strip);
    expect(
      availabilityDatesSchema.parse({ ...strip, next_available_at: null }).next_available_at,
    ).toBeNull();
    expect(availabilityDatesSchema.parse({ ...strip, next_available_at: undefined })).toBeDefined();
  });

  it('AvailabilityDates is strict: a member of another shape, an unknown state or a UTC instant is refused', () => {
    expect(availabilityDatesSchema.safeParse({ ...strip, extra: 1 }).success).toBe(false);
    expect(
      availabilityDatesSchema.safeParse({
        ...strip,
        dates: [{ date: '2026-10-05', state: 'open' }],
      }).success,
    ).toBe(false);
    expect(
      availabilityDatesSchema.safeParse({ ...strip, next_available_at: '2026-10-05T10:15:00' })
        .success,
    ).toBe(false);
  });

  const slots = {
    date: '2026-10-06',
    slot_interval_minutes: 15,
    block_minutes: 30,
    duration_minutes: 30,
    no_eligible_employee: false,
    slots: [
      {
        starts_at: '2026-10-06T09:00:00+06:30',
        ends_at: '2026-10-06T09:30:00+06:30',
        block_starts_at: '2026-10-06T09:00:00+06:30',
        block_ends_at: '2026-10-06T09:30:00+06:30',
        employee_ids: [KO_AUNG, KO_MIN],
      },
    ],
  };

  it('AvailabilitySlots takes a start with its block and the barbers free at it', () => {
    expect(availabilitySlotsSchema.parse(slots)).toStrictEqual(slots);
    expect(
      availabilitySlotsSchema.parse({
        ...slots,
        slots: [],
        next_available_at: '2026-10-07T09:00:00+06:30',
      }).next_available_at,
    ).toBe('2026-10-07T09:00:00+06:30');
  });

  it('a start with no barber, or with a non-integer length, is refused', () => {
    const [first] = slots.slots;
    expect(
      availabilitySlotsSchema.safeParse({ ...slots, slots: [{ ...first, employee_ids: [] }] })
        .success,
    ).toBe(false);
    expect(availabilitySlotsSchema.safeParse({ ...slots, block_minutes: 32.5 }).success).toBe(
      false,
    );
  });

  it('AvailabilitySlot extends Slot: a parsed start is a Slot (the input of TimeSlotPicker)', () => {
    const [first] = availabilitySlotsSchema.parse(slots).slots;
    const slot: AvailabilitySlot | undefined = first;
    const asSlot: Slot | undefined = slot;
    expect(asSlot?.starts_at).toBe('2026-10-06T09:00:00+06:30');
  });

  it('AvailabilityNext takes a barber with a start and a barber with null (proposal reading 8)', () => {
    const next = {
      items: [
        { employee_id: KO_MIN, next_available_at: '2026-10-05T10:15:00+06:30' },
        { employee_id: KO_AUNG, next_available_at: null },
      ],
    };
    expect(availabilityNextSchema.parse(next)).toStrictEqual(next);
    expect(availabilityNextSchema.safeParse({ items: [{ next_available_at: null }] }).success).toBe(
      false,
    );
  });
});
