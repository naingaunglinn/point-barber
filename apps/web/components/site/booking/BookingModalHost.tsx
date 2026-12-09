'use client';

import { lazy, Suspense, useEffect } from 'react';

import type { Locale } from '@point/i18n';
import type { PublicBranchSummary } from '@point/shared';

import { isBookingOpen, useAddress } from '../../../lib/site/booking/open-state';
import { loadBookingFlow, openBookingModal } from '../../../lib/site/booking/prefetch';

// The host of the booking modal (FE-BK-00 · FE-PERF-01 · D12): opens it while `book=1` is in the address or the path
// is `/<locale>/book`; the modal is a chunk loaded on demand, fetched when idle. Without JavaScript the CTA is a link.
const BookingFlow = lazy(() =>
  loadBookingFlow().then((module) => ({ default: module.BookingFlow })),
);

export function BookingModalHost({
  locale,
  branches,
}: Readonly<{ locale: Locale; branches: readonly PublicBranchSummary[] }>) {
  const { pathname, search } = useAddress();
  const open = isBookingOpen(pathname, new URLSearchParams(search), locale);

  useEffect(() => {
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(() => void loadBookingFlow());
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(() => void loadBookingFlow(), 2_000);
    return () => clearTimeout(timer);
  }, []);

  // Book CTAs are plain links (server components): a plain click opens the modal in place, a hover or focus warms its
  // chunk; a modifier or middle click follows the link to `/<locale>/book`.
  useEffect(() => {
    const ctaOf = (event: Event): HTMLAnchorElement | null =>
      event.target instanceof Element ? event.target.closest('a[data-slot="book-cta"]') : null;
    const onClick = (event: MouseEvent) => {
      const link = ctaOf(event);
      if (link === null || event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      openBookingModal(link.dataset);
    };
    const warm = (event: Event) => {
      if (ctaOf(event) !== null) void loadBookingFlow();
    };
    const listeners: [string, EventListener][] = [
      ['click', onClick as EventListener],
      ['mouseover', warm],
      ['focusin', warm],
    ];
    for (const [type, listener] of listeners) document.addEventListener(type, listener);
    return () => {
      for (const [type, listener] of listeners) document.removeEventListener(type, listener);
    };
  }, []);

  return open ? (
    <Suspense fallback={null}>
      <BookingFlow locale={locale} branches={branches} />
    </Suspense>
  ) : null;
}
