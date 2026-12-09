'use client';

import { useSyncExternalStore } from 'react';

import type { Locale } from '@point/i18n';

// What the page needs to know before the booking modal's chunk has loaded (FE-BK-00 · FE-PERF-01 · design D12): the
// address bar as a store and whether it asks for the modal. Everything that writes the address lives in `address.ts`,
// in the lazy chunk, so the first load of the public site carries only this.
export const ADDRESS_CHANGED = 'point:booking-address';

export interface Address {
  readonly pathname: string;
  readonly search: string;
}

const snapshot = (): string => `${window.location.pathname}${window.location.search}`;

function subscribe(listener: () => void): () => void {
  window.addEventListener('popstate', listener);
  window.addEventListener(ADDRESS_CHANGED, listener);
  return () => {
    window.removeEventListener('popstate', listener);
    window.removeEventListener(ADDRESS_CHANGED, listener);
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

/** The modal is open on `?book=1` and on the `/<locale>/book` entry path (QR posters, shared links). */
export function isBookingOpen(pathname: string, params: URLSearchParams, locale: Locale): boolean {
  return (
    params.get('book') === '1' || pathname === `/${locale}/book` || pathname === `/${locale}/book/`
  );
}
