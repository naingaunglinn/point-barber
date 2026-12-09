import type { BookingSelection } from './url-state';

// The modal is a lazily loaded chunk (FE-BK-00 · FE-PERF-01 · design D12): the host imports it through this one
// function, and a Book CTA calls it on first hover or focus so the first open is instant. The promise is shared.
let loading: Promise<typeof import('../../../components/site/booking/BookingFlow')> | null = null;

export function loadBookingFlow() {
  loading ??= import('../../../components/site/booking/BookingFlow');
  return loading;
}

/**
 * A Book CTA's in-place open (FE-BK-00): the code that writes the address is in the modal's chunk, which a hover or
 * focus has usually fetched already; the click waits for it otherwise.
 */
export function openBookingModal(preselect: Partial<BookingSelection>): void {
  void import('./address').then((module) => module.openBooking(preselect));
}
