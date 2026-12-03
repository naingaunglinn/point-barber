import { type BusinessDate, type Instant, businessDateOf, toDate } from '@point/shared';

// The times of a booking and the block it takes from its barber (P3-RULE-05 · D-SCH-03 · D-SVC-07 · F-BK-16 ·
// add-staff-booking design D1): pure, no clock and no database.
//   ends_at          = starts_at + Σ duration_minutes
//   block_starts_at  = starts_at − travel
//   block_ends_at    = ends_at + Σ buffer_minutes + travel
//   business_date    = the Myanmar date of starts_at (never of the block or of ends_at)
// `travel` is the branch setting `home_service.travel_minutes` for a HOME booking and 0 for a BRANCH one; the
// caller passes it (read at create, or the booking's own travel on a reschedule — F-BK-16).

const MINUTE = 60_000;

export interface BlockItem {
  readonly duration_minutes: number;
  readonly buffer_minutes: number;
}

export interface BookingBlockInput {
  readonly starts_at: Instant | Date;
  readonly items: readonly BlockItem[];
  readonly travel_minutes: number;
}

export interface BookingTimes {
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly business_date: BusinessDate;
}

export const BookingBlock = {
  compute(input: BookingBlockInput): BookingTimes {
    const start = toDate(input.starts_at);
    const duration = input.items.reduce((total, item) => total + item.duration_minutes, 0);
    const buffer = input.items.reduce((total, item) => total + item.buffer_minutes, 0);
    const end = new Date(start.getTime() + duration * MINUTE);
    return {
      starts_at: start,
      ends_at: end,
      block_starts_at: new Date(start.getTime() - input.travel_minutes * MINUTE),
      block_ends_at: new Date(end.getTime() + (buffer + input.travel_minutes) * MINUTE),
      business_date: businessDateOf(start),
    };
  },
} as const;
