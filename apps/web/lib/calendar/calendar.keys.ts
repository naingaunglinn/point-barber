// The query keys of the calendar (add-booking-calendar design · add-staff-booking design D12): the root key
// `calendarKeys.all` is invalidated by every booking write, so an open calendar reads the new state. Created
// by whichever of #36 / #37 merges first.

export const calendarKeys = {
  all: ['calendar'] as const,
} as const;
