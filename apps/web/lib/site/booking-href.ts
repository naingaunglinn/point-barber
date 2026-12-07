import type { Locale } from '@point/i18n';

// The one builder of booking entry addresses (add-public-website-pages task 5.2 · design D12 · FE-GLB-04 ·
// FE-BK-00 · D-BKG-01): `/<locale>/book`, plus `branch`, `barber` and `svc` when the context has them. Every
// Book button is a real link to it — it works without JavaScript and for crawlers. The booking modal that
// opens on top of the page is `add-public-booking-modal`'s (#63).
export interface BookingTarget {
  readonly locale: Locale;
  /** A branch code, e.g. `B3`. */
  readonly branch?: string;
  /** A public barber's id. */
  readonly barber?: string;
  /** A service id. */
  readonly service?: string;
}

export function bookingHref({ locale, branch, barber, service }: BookingTarget): string {
  const query = new URLSearchParams();
  if (branch !== undefined) query.set('branch', branch);
  if (barber !== undefined) query.set('barber', barber);
  if (service !== undefined) query.set('svc', service);
  const search = query.toString();
  return search === '' ? `/${locale}/book` : `/${locale}/book?${search}`;
}
