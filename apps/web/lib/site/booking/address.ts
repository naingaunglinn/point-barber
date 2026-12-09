'use client';

import { useSyncExternalStore } from 'react';

import { EMPTY_SELECTION, withSelection, type BookingSelection } from './url-state';

// The address bar as the booking modal's state (FE-BK-00 · FE-BK-12 · design D12): the modal reads the path and the
// query from `window.location`, and every change it makes goes through `pushState` (one per opening) or
// `replaceState` (each step), then tells the listeners — `pushState` raises no event of its own. Back is the
// browser's `popstate`. Next.js's history integration keeps `useSearchParams` of the page in step.
const CHANGED = 'point:booking-address';

export interface Address {
  readonly pathname: string;
  readonly search: string;
}

const snapshot = (): string => `${window.location.pathname}${window.location.search}`;

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener);
  window.addEventListener(CHANGED, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(CHANGED, listener);
  };
}

/** The current path and query; empty on the server render, so the modal never opens in the cached HTML. */
export function useAddress(): Address {
  const text = useSyncExternalStore(subscribe, snapshot, () => '');
  const cut = text.indexOf('?');
  return cut === -1
    ? { pathname: text, search: '' }
    : { pathname: text.slice(0, cut), search: text.slice(cut) };
}

/** True while the modal's one history entry is the one `openBooking` pushed (closing it pops that entry). */
let pushedEntry = false;

const navigate = (mode: 'push' | 'replace', search: string): void => {
  const url = `${window.location.pathname}${search}${window.location.hash}`;
  if (mode === 'push') window.history.pushState(null, '', url);
  else window.history.replaceState(null, '', url);
  window.dispatchEvent(new Event(CHANGED));
};

/** A Book CTA's in-place open: one `push` onto the current address with the CTA's preselections. */
export function openBooking(preselect: Partial<BookingSelection> = {}): void {
  pushedEntry = true;
  navigate('push', withSelection(window.location.search, { ...EMPTY_SELECTION, ...preselect }));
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
