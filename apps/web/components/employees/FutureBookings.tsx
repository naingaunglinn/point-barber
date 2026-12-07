'use client';

import { useTranslations } from 'next-intl';

import { DataText, DateText } from '@point/ui';

import type { FutureBooking } from '../../lib/employees/warnings';

// The bookings that still need another barber (add-employee-management spec "Status changes ask first, show the
// consequence and then list the future bookings" · AD-EMP-03 · P1.EMP.05 / P1.EMP.08 · D-BKG-19): the text
// `employee.status.futureBookings`, then one line per booking "08/Oct/2026 10:00 AM · Ma Su", in the order the
// API gives. Nothing when there is none. Nothing here changes a booking — they stay where they are.

export function FutureBookings({
  bookings,
  testId = 'employee-future-bookings',
}: Readonly<{ bookings: readonly FutureBooking[]; testId?: string }>) {
  const t = useTranslations('employee.status');
  if (bookings.length === 0) return null;
  return (
    <div className="grid gap-1 text-sm" data-testid={testId}>
      <p className="font-semibold">{t('futureBookings')}</p>
      <ul className="grid gap-0.5">
        {bookings.map((booking) => (
          <li key={booking.id} data-testid={`future-booking-${booking.id}`}>
            <DateText value={booking.starts_at} mode="datetime" />
            {' · '}
            <DataText>{booking.customer_name}</DataText>
          </li>
        ))}
      </ul>
    </div>
  );
}
