'use client';

import type { MouseEvent, ReactNode } from 'react';

import { buttonClassName, type ButtonVariant } from '@point/ui';

import { openBooking } from '../../lib/site/booking/address';
import { loadBookingFlow } from '../../lib/site/booking/prefetch';
import { bookingHref, type BookingTarget } from '../../lib/site/booking-href';

// Every Book button of the site (FE-GLB-04 · FE-IA-07 · FE-BK-00 · design D12): one component, a real link to
// `/<locale>/book` — with `branch`, `barber` and `svc` when the context has them — so it works without
// JavaScript and for crawlers. A plain click opens the booking modal in place on top of the page the visitor is
// reading (one history entry, `?book=1&…`); a click with a modifier key, a middle click and a browser without
// scripts follow the link. The first hover or focus fetches the modal's chunk. Styled as the shared button: black
// with white text (D-UX-02).
export function BookCta({
  variant = 'primary',
  fullWidth = false,
  className,
  ariaLabel,
  children,
  ...target
}: BookingTarget &
  Readonly<{
    variant?: ButtonVariant;
    fullWidth?: boolean;
    className?: string;
    /** A longer accessible name that starts with the visible word, where a list repeats the button. */
    ariaLabel?: string;
    children: ReactNode;
  }>) {
  return (
    <a
      href={bookingHref(target)}
      onClick={(event: MouseEvent<HTMLAnchorElement>) => {
        if (event.defaultPrevented || event.button !== 0) return;
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        openBooking({
          branch: target.branch === undefined ? null : target.branch.toUpperCase(),
          barber: target.barber ?? null,
          services: target.service === undefined ? [] : [target.service],
          options: target.service === undefined ? [] : [null],
        });
      }}
      onMouseEnter={() => void loadBookingFlow()}
      onFocus={() => void loadBookingFlow()}
      data-slot="book-cta"
      aria-label={ariaLabel}
      className={buttonClassName({ variant, fullWidth }, className)}
    >
      {children}
    </a>
  );
}
