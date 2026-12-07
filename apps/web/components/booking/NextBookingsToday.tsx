'use client';

import { useLocale, useTranslations } from 'next-intl';

import {
  type BookingDto,
  BookingCancelActor,
  BookingStatus,
  type Instant,
  formatTime,
  todayMmt,
} from '@point/shared';
import { CardList, ErrorState, StatusBadge, useFormat, useGuardedRouter, useNow } from '@point/ui';

import { servicesText } from '../../lib/booking/format';
import { useMyBookings } from '../../lib/booking/read.queries';
import { screenProblem } from '../../lib/pos/problem';

// "Next bookings today" on Today, under "In progress" (AD-TODAY-01 item 5 · AD-TODAY-04 · P3.BKG.03 ·
// add-staff-booking task 8.3): the caller's bookings of today — the BOOKED and STARTED ones and a booking the
// customer cancelled, which reads "Cancelled by customer" for the rest of the day. Each is a card
// "4:00 PM · Ma Su · Haircut" that opens the booking. Nothing today: the section is not shown.

export function NextBookingsToday() {
  const t = useTranslations('today.nextBookings');
  const locale = useLocale() as 'my' | 'en';
  const format = useFormat('NextBookingsToday');
  const router = useGuardedRouter();
  const today = todayMmt(useNow());
  const bookings = useMyBookings({ from: today, to: today });
  if (bookings.data === undefined && bookings.isError) {
    return (
      <ErrorState problem={screenProblem(bookings.error)} onRetry={() => bookings.refetch()} />
    );
  }
  const rows = (bookings.data ?? []).filter(
    (booking) =>
      booking.status === BookingStatus.BOOKED ||
      booking.status === BookingStatus.STARTED ||
      (booking.status === BookingStatus.CANCELLED &&
        booking.cancel?.actor === BookingCancelActor.CUSTOMER),
  );
  if (bookings.data !== undefined && rows.length === 0) return null;
  return (
    <section
      className="grid gap-3"
      aria-labelledby="today-next-bookings"
      data-testid="today-bookings"
    >
      <h2 id="today-next-bookings" className="text-lg font-semibold">
        {t('title')}
      </h2>
      <CardList
        rows={rows}
        loading={bookings.data === undefined}
        rowKey={(booking: BookingDto) => booking.id}
        onRowPress={(booking) => router.push(`/bookings/${booking.id}`)}
        card={(booking) => ({
          fields: [
            <span key="title" className="font-numeric">
              {formatTime(booking.starts_at as Instant, format)} · {booking.customer_name} ·{' '}
              {servicesText(booking, locale)}
            </span>,
            booking.status === BookingStatus.CANCELLED ? (
              <span key="cancelled" data-testid="booking-cancelled-by-customer">
                {t('cancelledByCustomer')}
              </span>
            ) : (
              <StatusBadge key="status" table="bookings" code={booking.status} />
            ),
          ],
        })}
      />
    </section>
  );
}
