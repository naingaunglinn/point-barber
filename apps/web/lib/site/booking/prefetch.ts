// The modal is a lazy chunk (FE-BK-00 · FE-PERF-01 · D12): the host loads it here, a CTA hover or focus warms it.
let loading: Promise<typeof import('../../../components/site/booking/BookingFlow')> | null = null;

export function loadBookingFlow() {
  loading ??= import('../../../components/site/booking/BookingFlow');
  return loading;
}

/** A Book CTA's in-place open (FE-BK-00): the address writer is in the modal's chunk; `data` is the CTA's `data-`. */
export function openBookingModal(data: DOMStringMap): void {
  void import('./address').then((module) => module.openBookingFrom(data));
}
