import {
  type PublicAvailabilityDatesDto,
  type PublicAvailabilitySlotsDto,
  toMmtIso,
} from '@point/shared';

import type { AvailabilityDays, AvailabilitySlots } from '../../scheduling/index.js';

// The public shapes of #33's availability answers (API-PUB-02 · P2-RULE-10): `PublicAvailabilityDates` and
// `PublicAvailabilitySlots`, with no block, buffer or branch member. P3.PUB.02 / 03 (add-public-booking-modal design D5)
// and the manage link's P3.PUB.08 / 09 (add-public-booking-manage design D2) answer through the same two functions.

export function toPublicDatesDto(days: AvailabilityDays): PublicAvailabilityDatesDto {
  return {
    window: { from: days.window.from, to: days.window.to },
    no_eligible_employee: days.no_eligible_employee,
    dates: days.days.map((day) => ({
      date: day.date,
      state: day.state,
      first_slot_at: day.first_slot_at === null ? null : toMmtIso(day.first_slot_at),
      closure_notice_mm: day.closure?.notice_mm ?? null,
      closure_notice_en: day.closure?.notice_en ?? null,
    })),
    next_available_at: days.next_available_at === null ? null : toMmtIso(days.next_available_at),
  };
}

export function toPublicSlotsDto(day: AvailabilitySlots): PublicAvailabilitySlotsDto {
  return {
    date: day.date,
    slot_interval_minutes: day.interval,
    duration_minutes: day.duration_minutes,
    no_eligible_employee: day.no_eligible_employee,
    slots: day.starts.map((start) => ({
      starts_at: toMmtIso(start.starts_at),
      ends_at: toMmtIso(start.ends_at),
      employee_ids: [...start.employee_ids],
    })),
    next_available_at: day.next_available_at === null ? null : toMmtIso(day.next_available_at),
  };
}
