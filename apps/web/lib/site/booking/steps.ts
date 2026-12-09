import type { BookingSelection } from './url-state';

// The order of the steps and what each still needs (FE-BK-03 · FE-BK-13). The default order is Services → Barber →
// Date and time → Your details → Confirm; the branch comes first only when the address names none (FE-BK-02).

export const BOOKING_STEPS = ['services', 'barber', 'time', 'details', 'confirm'] as const;
export type BookingStep = (typeof BOOKING_STEPS)[number];

/** The branch step comes before the five of the breadcrumb and is not one of them (FE-BK-02 · FE-BK-14). */
export type ModalStep = BookingStep | 'branch';

export const isBookingStep = (value: string): value is BookingStep =>
  BOOKING_STEPS.some((step) => step === value);

export type Missing = 'branch' | 'services' | 'barber' | 'time' | 'details';

/** The branch step opens when the address names no branch or one the site does not list (FE-BK-02). */
export const firstStep = (selection: BookingSelection, known: readonly string[]): ModalStep =>
  selection.branch === null || !known.includes(selection.branch) ? 'branch' : 'services';

/** The step after `step`; `null` after the last, where *Confirm booking* takes over. */
export function nextStep(step: ModalStep): BookingStep | null {
  if (step === 'branch') return 'services';
  const next = BOOKING_STEPS[BOOKING_STEPS.indexOf(step) + 1];
  return next ?? null;
}

/**
 * What the current step still needs, named for the disabled *Continue* ("Choose a time"). "Any available barber" is
 * `barber === null` and is a complete answer, so the barber step never blocks; the details step is the form's own.
 */
export function missingFor(step: ModalStep, selection: BookingSelection): Missing | null {
  if (step === 'branch') return selection.branch === null ? 'branch' : null;
  if (step === 'services') return selection.services.length === 0 ? 'services' : null;
  if (step === 'time') return selection.date === null || selection.time === null ? 'time' : null;
  return null;
}
