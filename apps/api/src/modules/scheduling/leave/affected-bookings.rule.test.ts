import { describe, expect, it } from 'vitest';

import type { BookedBlock } from '../bookings/booked-blocks.js';
import { affectedBookings } from './affected-bookings.rule.js';

// add-leave-requests task 3.6 — spec "A leave lists the bookings that fall inside its time" (P2-RULE-09 ·
// D-BKG-19 · AD-LV-02): the BOOKED rows whose block overlaps a covered interval, the end excluded, ordered by
// `starts_at` then `booking_id`. Instants are Myanmar Time (+06:30).
const mmt = (local: string): Date => new Date(`${local}+06:30`);
const AUNG = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e04';
const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e33';

function block(
  id: string,
  start: string,
  end: string,
  members: Partial<BookedBlock> = {},
): BookedBlock {
  return {
    booking_id: id,
    booked_employee_id: AUNG,
    branch_id: B3,
    status: 1,
    business_date: start.slice(0, 10),
    starts_at: mmt(start),
    ends_at: mmt(end),
    block_starts_at: mmt(start),
    block_ends_at: mmt(end),
    customer_name: id,
    ...members,
  };
}
const interval = (start: string, end: string) => ({
  start: mmt(start).getTime(),
  end: mmt(end).getTime(),
});
const FULL_08 = [interval('2026-10-08T00:00:00', '2026-10-09T00:00:00')];

describe('add-leave-requests · leave · affectedBookings', () => {
  it('Scenario: A full day with two bookings — the CANCELLED row is dropped, the DTO carries the wire members', () => {
    const rows = [
      block('b-2', '2026-10-08T14:00:00', '2026-10-08T14:45:00', { customer_name: 'Ko Phyo' }),
      block('b-1', '2026-10-08T10:00:00', '2026-10-08T10:30:00', { customer_name: 'Ma Su' }),
      block('b-x', '2026-10-08T11:00:00', '2026-10-08T11:30:00', { status: 0 }),
    ];
    expect(affectedBookings(rows, FULL_08)).toStrictEqual([
      {
        booking_id: 'b-1',
        branch_id: B3,
        starts_at: '2026-10-08T10:00:00+06:30',
        ends_at: '2026-10-08T10:30:00+06:30',
        customer_name: 'Ma Su',
        status: 1,
      },
      {
        booking_id: 'b-2',
        branch_id: B3,
        starts_at: '2026-10-08T14:00:00+06:30',
        ends_at: '2026-10-08T14:45:00+06:30',
        customer_name: 'Ko Phyo',
        status: 1,
      },
    ]);
  });

  it('Scenario: The cut-off boundary — a block ending at 13:00 is in the morning, one starting at 13:00 in the afternoon', () => {
    const rows = [
      block('b-su', '2026-10-09T12:30:00', '2026-10-09T13:00:00'),
      block('b-phyo', '2026-10-09T13:00:00', '2026-10-09T13:30:00'),
    ];
    const morning = [interval('2026-10-09T00:00:00', '2026-10-09T13:00:00')];
    const afternoon = [interval('2026-10-09T13:00:00', '2026-10-10T00:00:00')];
    expect(affectedBookings(rows, morning).map((item) => item.booking_id)).toStrictEqual(['b-su']);
    expect(affectedBookings(rows, afternoon).map((item) => item.booking_id)).toStrictEqual([
      'b-phyo',
    ]);
  });

  it('a block that only touches the interval is not listed, one that crosses it is', () => {
    const rows = [
      block('before', '2026-10-07T23:30:00', '2026-10-08T00:00:00'),
      block('across-start', '2026-10-07T23:50:00', '2026-10-08T00:20:00'),
      block('after', '2026-10-09T00:00:00', '2026-10-09T00:30:00'),
      block('across-end', '2026-10-08T23:50:00', '2026-10-09T00:20:00'),
    ];
    expect(affectedBookings(rows, FULL_08).map((item) => item.booking_id)).toStrictEqual([
      'across-start',
      'across-end',
    ]);
  });

  it('tests the block (services plus buffers), not the booking times', () => {
    const rows = [
      block('padded', '2026-10-09T00:10:00', '2026-10-09T00:40:00', {
        block_starts_at: mmt('2026-10-08T23:55:00'),
        block_ends_at: mmt('2026-10-09T00:45:00'),
      }),
    ];
    expect(affectedBookings(rows, FULL_08)).toHaveLength(1);
  });

  it('several intervals: a booking is listed once; equal start times order by booking id', () => {
    const rows = [
      block('b-b', '2026-10-05T10:00:00', '2026-10-05T10:30:00'),
      block('b-a', '2026-10-05T10:00:00', '2026-10-05T10:30:00'),
      block('b-c', '2026-10-06T09:00:00', '2026-10-06T09:30:00'),
    ];
    const intervals = [
      interval('2026-10-05T00:00:00', '2026-10-06T00:00:00'),
      interval('2026-10-06T00:00:00', '2026-10-07T00:00:00'),
    ];
    expect(affectedBookings(rows, intervals).map((item) => item.booking_id)).toStrictEqual([
      'b-a',
      'b-b',
      'b-c',
    ]);
  });

  it('a leave that covers no time has none', () => {
    expect(
      affectedBookings([block('b-1', '2026-10-08T10:00:00', '2026-10-08T10:30:00')], []),
    ).toStrictEqual([]);
  });
});
