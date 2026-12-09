'use client';

import { lazy, Suspense, useEffect } from 'react';

import type { Locale } from '@point/i18n';
import type { PublicBranchSummary } from '@point/shared';

import { useAddress } from '../../../lib/site/booking/address';
import { loadBookingFlow } from '../../../lib/site/booking/prefetch';
import { isBookingOpen } from '../../../lib/site/booking/url-state';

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

  return open ? (
    <Suspense fallback={null}>
      <BookingFlow locale={locale} branches={branches} />
    </Suspense>
  ) : null;
}
