import type { ReactNode } from 'react';

import { buttonClassName, type ButtonVariant } from '@point/ui';

import { bookingHref, type BookingTarget } from '../../lib/site/booking-href';

// Every Book button of the site (FE-GLB-04 · FE-IA-07 · FE-BK-00 · design D12): one component, a real link to
// `/<locale>/book` — with `branch`, `barber` and `svc` when the context has them — so it works without
// JavaScript and for crawlers. A server component, so the first load carries none of its code: it names its
// preselections in `data-` members, and the booking host (`BookingModalHost`, one listener for the whole page) opens
// the modal in place on a plain click and fetches its chunk on the first hover or focus (FE-PERF-01). Styled as the
// shared button: black with white text (D-UX-02).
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
      data-slot="book-cta"
      data-branch={target.branch}
      data-barber={target.barber}
      data-svc={target.service}
      aria-label={ariaLabel}
      className={buttonClassName({ variant, fullWidth }, className)}
    >
      {children}
    </a>
  );
}
