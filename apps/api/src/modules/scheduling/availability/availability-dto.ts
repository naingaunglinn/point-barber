import {
  type AvailabilityDates,
  type AvailabilityNext,
  type AvailabilitySlots as AvailabilitySlotsDto,
  toMmtIso,
} from '@point/shared';

import type {
  AvailabilityDays,
  AvailabilityItem,
  AvailabilitySlots,
  NextAvailable,
} from './availability-types.js';

// The wire form of the three lookups (add-availability-lookup design D7 · task 4.9 · API-DATA-03): instants as
// ISO 8601 with `+06:30` through `toMmtIso`, ids only, integers for the lengths. `unqualified` stays in process.

const iso = (at: Date | null): string | null => (at === null ? null : toMmtIso(at));

/** The request's `item=<service_id>[:<service_variant_id>]` values as the function's items, in order. */
export function itemsOf(values: readonly string[]): AvailabilityItem[] {
  return values.map((value) => {
    const [service_id = '', variant] = value.split(':');
    return variant === undefined
      ? { service_id }
      : { service_id, service_variant_id: variant };
  });
}

/** The one employee a lookup asks for, as the function takes it (omitted = any barber). */
export const askedOf = (employeeId: string | undefined): readonly string[] | null =>
  employeeId === undefined ? null : [employeeId];

export function toDatesDto(days: AvailabilityDays): AvailabilityDates {
  return {
    branch_id: days.branch_id,
    window: { from: days.window.from, to: days.window.to },
    no_eligible_employee: days.no_eligible_employee,
    dates: days.days.map((day) => ({
      date: day.date,
      state: day.state,
      first_slot_at: iso(day.first_slot_at),
      closure_notice_mm: day.closure?.notice_mm ?? null,
      closure_notice_en: day.closure?.notice_en ?? null,
    })),
    next_available_at: iso(days.next_available_at),
  };
}

export function toSlotsDto(day: AvailabilitySlots): AvailabilitySlotsDto {
  return {
    date: day.date,
    slot_interval_minutes: day.interval,
    block_minutes: day.block_minutes,
    duration_minutes: day.duration_minutes,
    no_eligible_employee: day.no_eligible_employee,
    slots: day.starts.map((start) => ({
      starts_at: toMmtIso(start.starts_at),
      ends_at: toMmtIso(start.ends_at),
      block_starts_at: toMmtIso(start.block_starts_at),
      block_ends_at: toMmtIso(start.block_ends_at),
      employee_ids: [...start.employee_ids],
    })),
    next_available_at: iso(day.next_available_at),
  };
}

export function toNextDto(items: readonly NextAvailable[]): AvailabilityNext {
  return {
    items: items.map((item) => ({
      employee_id: item.employee_id,
      next_available_at: iso(item.next_available_at),
    })),
  };
}
