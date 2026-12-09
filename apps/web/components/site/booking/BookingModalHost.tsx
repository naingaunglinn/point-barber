'use client';

import { lazy, Suspense, useEffect } from 'react';

import type { Locale } from '@point/i18n';
import type { PublicBranchSummary } from '@point/shared';

import { isBookingOpen, useAddress } from '../../../lib/site/booking/open-state';
import { loadBookingFlow, openBookingModal } from '../../../lib/site/booking/prefetch';

// The host of the booking modal in the site frame (FE-BK-00 · FE-GLB-04 · FE-PERF-01 · design D12): it opens the
// modal while `book=1` is in the address or the path is `/<locale>/book`, and nothing else — the modal and its
// state are a chunk loaded on demand, fetched when the browser is idle so the first open is instant. Without
// JavaScript the CTA stays a link and `/book` shows its no-script message.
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

  // The Book CTAs are plain links (server components): this one listener opens the modal in place on a plain click and
  // warms its chunk on the first hover or focus. A click with a modifier key, a middle click and a browser without
  // scripts follow the link to `/<locale>/book`.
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
    document.addEventListener('click', onClick);
    document.addEventListener('mouseover', warm);
    document.addEventListener('focusin', warm);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('mouseover', warm);
      document.removeEventListener('focusin', warm);
    };
  }, []);

  return open ? (
    <Suspense fallback={null}>
      <BookingFlow locale={locale} branches={branches} />
    </Suspense>
  ) : null;
}
