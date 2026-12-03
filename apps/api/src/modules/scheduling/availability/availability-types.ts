import type { BusinessDate, LocationType } from '@point/shared';

import type { DayState } from './availability.rule.js';

// The request and the answers of `Availability` (add-availability-lookup design D3). Instants are `Date`s: the
// controller of part A5 maps them with `toMmtIso` (D7); `employee_ids` hold ids only.

/** A quoted item: its length and price come from the quote (P2-RULE-05). */
export interface AvailabilityItem {
  readonly service_id: string;
  readonly service_variant_id?: string | null;
}

/**
 * A kept booking item of a reschedule (P3-RULE-06): its snapshot length is used as given — the item checks, the
 * price check and the quote skip it — but the candidate must still be assigned and eligible for its service.
 */
export interface FixedAvailabilityItem extends AvailabilityItem {
  readonly fixed: { readonly duration_minutes: number; readonly buffer_minutes: number };
}

export interface AvailabilityQuery {
  readonly branch_id: string;
  readonly location_type: LocationType;
  /** At least one, in request order (back to back — D-BKG-03); quoted or fixed. */
  readonly items: readonly (AvailabilityItem | FixedAvailabilityItem)[];
  /** Omitted or null = any candidate (D-BKG-05); a list restricts the candidates to those employees. */
  readonly employee_ids?: readonly string[] | null;
  /** The booking a reschedule moves: its block takes no time (D-BKG-12 · reading 13). */
  readonly exclude_booking_id?: string | null;
  /**
   * The booking's own travel (`starts_at − block_starts_at`, P3-RULE-05 / 06): replaces the branch setting.
   * Omitted = `home_service.travel_minutes` at HOME, 0 at the branch.
   */
  readonly travel_minutes?: number | null;
}

/** One offered start with the times of its block and every candidate free for it (picker order). */
export interface AvailabilityStart {
  readonly starts_at: Date;
  readonly ends_at: Date;
  readonly block_starts_at: Date;
  readonly block_ends_at: Date;
  readonly employee_ids: readonly string[];
}

/**
 * Why the one employee asked for is not a candidate on a date (design D3 step 9 — in-process only, never on
 * the wire). `item_indexes` = the request items whose service the employee is not eligible for.
 */
export interface Unqualified {
  readonly employee_id: string;
  readonly reason: 'inactive' | 'not_assigned_to_branch' | 'not_eligible';
  readonly item_indexes?: readonly number[];
}

export interface AvailabilityDay {
  readonly date: BusinessDate;
  readonly state: DayState;
  /** The closure covering the date, with its notices; null when the date is open. */
  readonly closure: { readonly notice_mm: string; readonly notice_en: string | null } | null;
  /** `booking.slot_interval_minutes`. */
  readonly interval: number;
  /** The lengths of the response: the one barber's own, else the branch's (owner AV1). */
  readonly duration_minutes: number;
  readonly block_minutes: number;
  readonly starts: readonly AvailabilityStart[];
  readonly first_slot_at: Date | null;
  readonly unqualified?: Unqualified;
}

export interface AvailabilityDays {
  readonly branch_id: string;
  /** The advance window `{ today, today + booking.advance_window_days }`, whatever `from` / `to` are (reading 6). */
  readonly window: { readonly from: BusinessDate; readonly to: BusinessDate };
  readonly no_eligible_employee: boolean;
  /** One entry per date `from … to`, ascending. */
  readonly days: readonly AvailabilityDay[];
  /** The earliest offered start from `from` to the window's last date (reading 7). */
  readonly next_available_at: Date | null;
}

export interface AvailabilitySlots extends AvailabilityDay {
  readonly no_eligible_employee: boolean;
  /** Set only when `starts` is empty: the earliest start on a later date of the window. */
  readonly next_available_at: Date | null;
}

export interface NextAvailable {
  readonly employee_id: string;
  readonly next_available_at: Date | null;
}
