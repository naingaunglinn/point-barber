// The query keys of the calendar (CG-UI-07 · add-booking-calendar design D4 · "Shared pieces"): every query and
// invalidation of lib/calendar takes its key from here. Every booking mutation of a drawer (add-staff-booking,
// later reschedule, no-show, start) invalidates `all`, so the open calendar loads again after a save.
// The first of add-staff-booking / add-booking-calendar to merge creates this file; the other imports it.

/** The parameters of a feed or roster read — the same for the Day view and the views of #86. */
export interface CalendarParams {
  readonly branch_id?: string;
  readonly employee_id?: string;
  /** Business dates, `YYYY-MM-DD` (D-PLT-15). */
  readonly from: string;
  readonly to: string;
  readonly include_cancelled?: boolean;
}

/** The parameters of the column names read (P1.EMP.09): the branch and the date. */
export interface CalendarNamesParams {
  readonly branch_id?: string;
  readonly date: string;
}

/** The members a key carries, in a fixed order, with `include_cancelled` always present. */
function normalised(params: CalendarParams) {
  return {
    ...(params.branch_id === undefined ? {} : { branch_id: params.branch_id }),
    ...(params.employee_id === undefined ? {} : { employee_id: params.employee_id }),
    from: params.from,
    to: params.to,
    include_cancelled: params.include_cancelled ?? false,
  };
}

export const calendarKeys = {
  /** The root: invalidating it reloads the feed and the roster of every view. */
  all: ['calendar'] as const,
  /** The feed of every parameter set — what a booking event invalidates (add-booking-calendar-views design D6). */
  bookingsRoot: ['calendar', 'bookings'] as const,
  /** The roster of every parameter set — what a schedule or leave event invalidates. */
  rosterRoot: ['calendar', 'roster'] as const,
  /** P3.BKG.02 — the feed. */
  bookings: (params: CalendarParams) => ['calendar', 'bookings', normalised(params)] as const,
  /** P2.SHF.01 — the shifts, closures and leave blocks beside the feed (same parameters). */
  roster: (params: CalendarParams) => ['calendar', 'roster', normalised(params)] as const,
  /** P1.EMP.09 — the names of the columns; outside `all`, it is an employee read. */
  names: (params: CalendarNamesParams) =>
    [
      'employees',
      'pickable',
      {
        ...(params.branch_id === undefined ? {} : { branch_id: params.branch_id }),
        date: params.date,
      },
    ] as const,
};
