import { toMmtIso } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { BookingBlock } from './booking-block.js';

// add-staff-booking task 2.4 — spec "The booking's times and the barber's block are computed from its items"
// (P3-RULE-05 · D-SCH-03 · D-SVC-07 · D-PLT-15): the scenarios of 06/Oct/2026 at B3.
const haircut = { duration_minutes: 30, buffer_minutes: 0 };
const shave = { duration_minutes: 15, buffer_minutes: 0 };
const wash = { duration_minutes: 10, buffer_minutes: 0 };

const times = (input: Parameters<typeof BookingBlock.compute>[0]) => {
  const result = BookingBlock.compute(input);
  return {
    ends_at: toMmtIso(result.ends_at),
    block_starts_at: toMmtIso(result.block_starts_at),
    block_ends_at: toMmtIso(result.block_ends_at),
    business_date: result.business_date,
  };
};

describe('BookingBlock.compute', () => {
  it('Scenario: Three services back to back — 30 + 15 + 10 = 55 minutes from 10:00 AM', () => {
    expect(
      times({
        starts_at: '2026-10-06T10:00:00+06:30',
        items: [haircut, shave, wash],
        travel_minutes: 0,
      }),
    ).toStrictEqual({
      ends_at: '2026-10-06T10:55:00+06:30',
      block_starts_at: '2026-10-06T10:00:00+06:30',
      block_ends_at: '2026-10-06T10:55:00+06:30',
      business_date: '2026-10-06',
    });
  });

  it('Scenario: A buffer after the haircut — ends 2:45 PM, the block ends 2:50 PM', () => {
    expect(
      times({
        starts_at: '2026-10-06T14:00:00+06:30',
        items: [{ ...haircut, buffer_minutes: 5 }, shave],
        travel_minutes: 0,
      }),
    ).toStrictEqual({
      ends_at: '2026-10-06T14:45:00+06:30',
      block_starts_at: '2026-10-06T14:00:00+06:30',
      block_ends_at: '2026-10-06T14:50:00+06:30',
      business_date: '2026-10-06',
    });
  });

  it('Scenario: Travel both ways at home — 2:00 – 2:30 PM, block 1:30 – 3:00 PM', () => {
    expect(
      times({ starts_at: '2026-10-06T14:00:00+06:30', items: [haircut], travel_minutes: 30 }),
    ).toStrictEqual({
      ends_at: '2026-10-06T14:30:00+06:30',
      block_starts_at: '2026-10-06T13:30:00+06:30',
      block_ends_at: '2026-10-06T15:00:00+06:30',
      business_date: '2026-10-06',
    });
  });

  it('adds the buffers of every item and the travel to the block end', () => {
    expect(
      times({
        starts_at: '2026-10-06T14:00:00+06:30',
        items: [
          { duration_minutes: 30, buffer_minutes: 5 },
          { duration_minutes: 15, buffer_minutes: 10 },
        ],
        travel_minutes: 20,
      }),
    ).toMatchObject({
      ends_at: '2026-10-06T14:45:00+06:30',
      block_starts_at: '2026-10-06T13:40:00+06:30',
      block_ends_at: '2026-10-06T15:20:00+06:30',
    });
  });

  it('Scenario: Late evening keeps its date — 8:45 PM stays 2026-10-06', () => {
    const result = BookingBlock.compute({
      starts_at: '2026-10-06T20:45:00+06:30',
      items: [wash],
      travel_minutes: 0,
    });
    expect(result.business_date).toBe('2026-10-06');
    expect(toMmtIso(result.ends_at)).toBe('2026-10-06T20:55:00+06:30');
  });

  it('takes the date from starts_at, not from the end or the block: 11:50 PM and 00:10 AM MMT', () => {
    const late = BookingBlock.compute({
      starts_at: '2026-10-06T23:50:00+06:30',
      items: [haircut],
      travel_minutes: 0,
    });
    expect(late.business_date).toBe('2026-10-06');
    expect(toMmtIso(late.ends_at)).toBe('2026-10-07T00:20:00+06:30');
    const early = BookingBlock.compute({
      starts_at: '2026-10-07T00:10:00+06:30',
      items: [haircut],
      travel_minutes: 30,
    });
    expect(early.business_date).toBe('2026-10-07');
    expect(toMmtIso(early.block_starts_at)).toBe('2026-10-06T23:40:00+06:30');
  });

  it('reads the same instant in UTC: 2026-10-06T07:30:00Z is 2:00 PM Myanmar time', () => {
    const result = BookingBlock.compute({
      starts_at: '2026-10-06T07:30:00Z',
      items: [haircut],
      travel_minutes: 0,
    });
    expect(toMmtIso(result.ends_at)).toBe('2026-10-06T14:30:00+06:30');
  });

  it('six services are 110 minutes (the father-and-son booking of the spec)', () => {
    const six = [haircut, shave, wash, haircut, shave, wash];
    expect(
      times({ starts_at: '2026-10-06T10:00:00+06:30', items: six, travel_minutes: 0 }).ends_at,
    ).toBe('2026-10-06T11:50:00+06:30');
  });
});
