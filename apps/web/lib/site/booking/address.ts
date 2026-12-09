'use client';

import { ADDRESS_CHANGED } from './open-state';
import { EMPTY_SELECTION, withSelection, type BookingSelection } from './url-state';

// The address bar as the booking modal's state (FE-BK-00 · FE-BK-12 · design D12): the modal reads the path and the
// query from `window.location`, and every change it makes goes through `pushState` (one per opening) or
// `replaceState` (each step), then tells the listeners — `pushState` raises no event of its own. Back is the
// browser's `popstate`. Next.js's history integration keeps `useSearchParams` of the page in step. The store the page
// reads is `open-state.ts`; this module is part of the modal's lazy chunk.
/** True while the modal's one history entry is the one `openBooking` pushed (closing it pops that entry). */
let pushedEntry = false;

const navigate = (mode: 'push' | 'replace', search: string): void => {
  const url = `${window.location.pathname}${search}${window.location.hash}`;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
  window.dispatchEvent(new Event(ADDRESS_CHANGED));
};

/** A Book CTA's in-place open: one `push` onto the current address with the CTA's preselections. */
export function openBooking(preselect: Partial<BookingSelection> = {}): void {
  pushedEntry = true;
  navigate('push', withSelection(window.location.search, { ...EMPTY_SELECTION, ...preselect }));
}

/** The CTA's `data-branch`, `data-barber` and `data-svc` as the preselections of `openBooking`. */
export function openBookingFrom(data: DOMStringMap): void {
  openBooking({
    branch: data['branch'] === undefined ? null : data['branch'].toUpperCase(),
    barber: data['barber'] ?? null,
    services: data['svc'] === undefined ? [] : [data['svc']],
    options: data['svc'] === undefined ? [] : [null],
  });
}

/** One step's choices: `replaceState`, never a new history entry. */
export function writeAddress(selection: BookingSelection): void {
  navigate('replace', withSelection(window.location.search, selection));
}

/** Put the booking back after Back was answered "Keep booking". */
export function restoreAddress(selection: BookingSelection): void {
  pushedEntry = true;
  navigate('push', withSelection(window.location.search, selection));
}

/** Closes the modal: pops the entry `openBooking` pushed, else drops the booking members of a shared or typed link. */
export function closeAddress(): void {
  if (pushedEntry) {
    pushedEntry = false;
    window.history.back();
    return;
  }
  navigate('replace', withSelection(window.location.search, null));
}
