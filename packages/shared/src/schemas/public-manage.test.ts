import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { PUBLIC_ARRAY_MAX } from '../constants/limits.js';
import { ErrorCode } from '../constants/error-codes.js';
import {
  publicCancelRequestSchema as cancel,
  publicManageDatesQuerySchema as datesQuery,
  publicManageSlotsQuerySchema as slotsQuery,
  publicReschedulePreviewRequestSchema as preview,
  publicReschedulePreviewSchema,
  publicRescheduleRequestSchema as reschedule,
} from './public-manage.js';

// add-public-booking-manage task 1.2 — the P3.PUB.08 – 12 schemas at each bound (OpenAPI Part 3
// `PublicRescheduleRequest` · `PublicReschedulePreview` · design D2 · owner PB7 ★ · API-PUB-02): the address and the note
// at 1,000 characters, `expected_total_amount` required by the confirm only, the item lists at `PUBLIC_ARRAY_MAX`.

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const ID = '0199b2a4-6c00-7000-8000-000000000001';
const ID2 = '0199b2a4-6c00-7000-8000-000000000002';
const AT = '2026-10-05T16:00:00+06:30';

describe('PublicRescheduleRequest — P3.PUB.11', () => {
  it('needs expected_total_amount and takes the rest as optional', () => {
    expect(reschedule.safeParse({ starts_at: AT, expected_total_amount: 8_000 }).success).toBe(
      true,
    );
    expect(fails(reschedule, { starts_at: AT })).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
  });

  it('holds the total as whole MMK, 0 or more', () => {
    expect(reschedule.safeParse({ starts_at: AT, expected_total_amount: 0 }).success).toBe(true);
    expect(fails(reschedule, { starts_at: AT, expected_total_amount: -1 })).toStrictEqual([
      'expected_total_amount:too_small',
    ]);
    expect(fails(reschedule, { starts_at: AT, expected_total_amount: 8_000.5 })).toStrictEqual([
      'expected_total_amount:invalid_type',
    ]);
  });

  it('keeps the address and its note to 1,000 characters after trimming', () => {
    const ok = {
      starts_at: AT,
      expected_total_amount: 8_000,
      location_type: 2,
      home_address: ` ${'a'.repeat(1_000)} `,
      home_address_note: 'b'.repeat(1_000),
    };
    expect(reschedule.safeParse(ok).success).toBe(true);
    expect(fails(reschedule, { ...ok, home_address: 'a'.repeat(1_001) })).toStrictEqual([
      'home_address:too_big',
    ]);
    expect(fails(reschedule, { ...ok, home_address_note: 'b'.repeat(1_001) })).toStrictEqual([
      'home_address_note:too_big',
    ]);
  });

  it('takes 1 to PUBLIC_ARRAY_MAX items and refuses an empty list or 101', () => {
    const item = () => ({ service_id: ID });
    const body = (items: unknown[]) => ({ starts_at: AT, expected_total_amount: 1, items });
    expect(reschedule.safeParse(body([item()])).success).toBe(true);
    expect(
      reschedule.safeParse(body(Array.from({ length: PUBLIC_ARRAY_MAX }, () => item()))).success,
    ).toBe(true);
    expect(fails(reschedule, body([]))).toStrictEqual(['items:too_small']);
    expect(
      fails(reschedule, body(Array.from({ length: PUBLIC_ARRAY_MAX + 1 }, () => item()))),
    ).toStrictEqual(['items:too_big']);
  });

  it('refuses one booking_item_id listed twice, on its second place', () => {
    const items = [
      { booking_item_id: ID, service_id: ID2 },
      { booking_item_id: ID, service_id: ID2 },
    ];
    expect(fails(reschedule, { starts_at: AT, expected_total_amount: 1, items })).toStrictEqual([
      'items.1.booking_item_id:custom',
    ]);
  });

  it('refuses an address member on a request that says BRANCH', () => {
    expect(
      fails(reschedule, {
        starts_at: AT,
        expected_total_amount: 1,
        location_type: 1,
        home_address: 'x',
      }),
    ).toStrictEqual(['home_address:custom']);
  });

  it('has no member for the customer, the phone or the branch — they are stripped', () => {
    const parsed = reschedule.parse({
      starts_at: AT,
      expected_total_amount: 1,
      phone: '09 4600 3344',
      customer_name: 'Ma Hla',
      branch: 'B1',
      booked_employee_id: ID,
    });
    expect(Object.keys(parsed)).toStrictEqual(['starts_at', 'expected_total_amount']);
  });

  it('names the barber employee_id, not booked_employee_id', () => {
    expect(
      reschedule.parse({ starts_at: AT, expected_total_amount: 1, employee_id: ID }).employee_id,
    ).toBe(ID);
    expect(
      fails(reschedule, { starts_at: AT, expected_total_amount: 1, employee_id: 'x' }),
    ).toStrictEqual(['employee_id:invalid_format']);
  });

  it('reads expected_updated_at as an instant with its offset', () => {
    const base = { starts_at: AT, expected_total_amount: 1 };
    expect(
      reschedule.safeParse({ ...base, expected_updated_at: '2026-10-05T10:00:00.123+06:30' })
        .success,
    ).toBe(true);
    expect(fails(reschedule, { ...base, expected_updated_at: '2026-10-05 10:00' })).toStrictEqual([
      'expected_updated_at:invalid_format',
    ]);
  });
});

describe('PublicRescheduleRequest — P3.PUB.10 (the preview)', () => {
  it('does not need expected_total_amount, and has the other checks of the confirm', () => {
    expect(preview.safeParse({ starts_at: AT }).success).toBe(true);
    expect(preview.safeParse({ starts_at: AT, expected_total_amount: 8_000 }).success).toBe(true);
    expect(
      fails(preview, { starts_at: AT, location_type: 1, home_address_note: 'x' }),
    ).toStrictEqual(['home_address_note:custom']);
    expect(fails(preview, { starts_at: AT, items: [] })).toStrictEqual(['items:too_small']);
  });
});

describe('PublicCancelRequest — P3.PUB.12', () => {
  it('takes a reason and a note of at most 1,000 characters', () => {
    expect(cancel.safeParse({ reason_id: ID }).success).toBe(true);
    expect(cancel.safeParse({ reason_id: ID, note: 'n'.repeat(1_000) }).success).toBe(true);
    expect(fails(cancel, { reason_id: ID, note: 'n'.repeat(1_001) })).toStrictEqual([
      'note:too_big',
    ]);
    expect(fails(cancel, {})).toStrictEqual(['reason_id:invalid_type']);
  });
});

describe('P3.PUB.08 / 09 queries', () => {
  it('reads neither keep nor item as two empty lists', () => {
    expect(datesQuery.parse({})).toStrictEqual({ keep: [], item: [] });
    expect(slotsQuery.parse({ date: '2026-10-05' })).toStrictEqual({
      keep: [],
      item: [],
      date: '2026-10-05',
    });
  });

  it('reads one value as a list of one and a repeated member as a list', () => {
    const parsed = slotsQuery.parse({ date: '2026-10-05', keep: ID, item: [`${ID}:${ID2}`, ID] });
    expect(parsed.keep).toStrictEqual([ID]);
    expect(parsed.item).toStrictEqual([`${ID}:${ID2}`, ID]);
  });

  it('refuses 101 item values and 101 keep values, and takes 100', () => {
    const many = (n: number) => Array.from({ length: n }, () => ID);
    expect(slotsQuery.safeParse({ date: '2026-10-05', item: many(PUBLIC_ARRAY_MAX) }).success).toBe(
      true,
    );
    expect(
      fails(slotsQuery, { date: '2026-10-05', item: many(PUBLIC_ARRAY_MAX + 1) }),
    ).toStrictEqual(['item:too_big']);
    expect(fails(datesQuery, { keep: many(PUBLIC_ARRAY_MAX + 1) })).toStrictEqual(['keep:too_big']);
  });

  it('refuses a malformed item, a bad date and a location other than 1 or 2', () => {
    expect(fails(slotsQuery, { date: '2026-10-05', item: 'haircut' })).toStrictEqual([
      'item.0:invalid_format',
    ]);
    expect(fails(slotsQuery, {})).toStrictEqual(['date:invalid_type']);
    expect(fails(datesQuery, { location_type: '3' })).toStrictEqual([
      'location_type:invalid_value',
    ]);
    expect(datesQuery.parse({ location_type: '2' }).location_type).toBe(2);
  });
});

describe('PublicReschedulePreview — API-PUB-02', () => {
  const item = {
    booking_item_id: ID,
    service_id: ID2,
    service_variant_id: null,
    unit_price_amount: 10_000,
    duration_minutes: 30,
    repriced: true,
    reason: 'barber_or_location_changed',
  };
  const answer = {
    available: true,
    unavailable_reason: null,
    current: {
      starts_at: '2026-10-05T15:00:00+06:30',
      ends_at: '2026-10-05T15:30:00+06:30',
      employee_id: ID,
      location_type: 1,
      total_amount: 8_000,
    },
    proposed: {
      starts_at: AT,
      ends_at: '2026-10-05T16:30:00+06:30',
      employee_id: ID2,
      location_type: 1,
      transport_fee_amount: null,
      items: [item],
      removed_item_ids: [],
      total_amount: 10_000,
    },
    price_change: {
      old_total_amount: 8_000,
      new_total_amount: 10_000,
      reason: 'barber_or_location_changed',
    },
  };

  it('accepts the shape of the answer', () => {
    expect(publicReschedulePreviewSchema.safeParse(answer).success).toBe(true);
  });

  it('refuses a block, a buffer or a booking id member anywhere', () => {
    const withMember = (path: 'top' | 'proposed' | 'item', member: string) => {
      const copy = structuredClone(answer);
      if (path === 'top') Object.assign(copy, { [member]: 1 });
      else if (path === 'proposed') Object.assign(copy.proposed, { [member]: 1 });
      else Object.assign(copy.proposed.items[0] ?? {}, { [member]: 1 });
      return copy;
    };
    for (const [path, member] of [
      ['top', 'booking_id'],
      ['proposed', 'block_starts_at'],
      ['proposed', 'block_ends_at'],
      ['proposed', 'booked_employee_id'],
      ['item', 'buffer_minutes'],
    ] as const) {
      expect(publicReschedulePreviewSchema.safeParse(withMember(path, member)).success).toBe(false);
    }
  });
});

describe('change_cutoff_passed', () => {
  it('is the code of the 422 of P3-RULE-10', () => {
    expect(ErrorCode.CHANGE_CUTOFF_PASSED).toBe('change_cutoff_passed');
  });
});
