'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type ClosureResult, WebsiteWarning, formatDateTime } from '@point/shared';
import { Button, DataText } from '@point/ui';

// The bookings inside a saved closure (spec "Bookings inside a closure are listed, never cancelled" ·
// P8-RULE-12 · owner F8 · owner WM9 = A · D-WEB-04): "Saved. 2 bookings fall on these dates — call the
// customers to move or cancel them." and the list — time, barber, and the customer when the API sent one
// (a `booking.*` code for the branch). Nothing is cancelled and nothing is sent. The list holds at most 100;
// the warning `truncated` says how many of how many.

const countOf = (value: unknown): number | undefined => (typeof value === 'number' ? value : undefined);

export function AffectedBookings({
  result,
  onClose,
}: Readonly<{ result: ClosureResult; onClose: () => void }>) {
  const t = useTranslations('website.closures');
  const tAction = useTranslations('common.action');
  const locale = useLocale() as Locale;
  const warning = result.warnings.find((item) => item.code === WebsiteWarning.BOOKINGS_IN_CLOSURE);
  const truncated = result.warnings.find((item) => item.code === WebsiteWarning.TRUNCATED);
  if (warning === undefined && result.affected_bookings.length === 0) return null;
  const count = countOf(warning?.params?.count) ?? result.affected_bookings.length;
  return (
    <section
      className="grid gap-3 rounded-md border border-border bg-warning-subtle p-4"
      aria-live="polite"
      data-testid="website-affected"
    >
      <p className="font-semibold" data-testid="website-affected-message">
        {t('affected', { count })}
      </p>
      <ul className="grid gap-1" data-testid="website-affected-list">
        {result.affected_bookings.map((booking) => (
          <li key={booking.booking_id} data-testid={`website-affected-${booking.booking_id}`}>
            {t('booking', {
              time: formatDateTime(booking.starts_at, { locale }),
              barber: booking.booked_employee.display_name,
            })}
            {booking.customer_name === undefined || booking.customer_name === null ? null : (
              <>
                {' · '}
                <DataText>{booking.customer_name}</DataText>
              </>
            )}
          </li>
        ))}
      </ul>
      {truncated === undefined ? null : (
        <p className="text-sm" data-testid="website-affected-truncated">
          {t('truncated', {
            shown: countOf(truncated.params?.shown) ?? result.affected_bookings.length,
            total: countOf(truncated.params?.total) ?? count,
          })}
        </p>
      )}
      <div>
        <Button onClick={onClose}>{tAction('close')}</Button>
      </div>
    </section>
  );
}
