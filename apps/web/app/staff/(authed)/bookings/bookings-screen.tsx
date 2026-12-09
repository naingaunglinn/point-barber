'use client';

import { useLocale, useTranslations } from 'next-intl';

import {
  type BookingDto,
  BookingChannel,
  type Instant,
  LocationType,
  formatTime,
  todayMmt,
} from '@point/shared';
import {
  CardList,
  DateText,
  EmptyState,
  ErrorState,
  FlagChip,
  PageHeader,
  StatusBadge,
  useFormat,
  useGuardedRouter,
  useNow,
} from '@point/ui';

import { StaffOfflineBanner } from '../../../../components/pos/OfflineHelp';
import { openBookingDrawer } from '../../../../lib/booking/open';
import { servicesText } from '../../../../lib/booking/format';
import { useMyBookings } from '../../../../lib/booking/read.queries';
import { screenProblem } from '../../../../lib/pos/problem';

// /bookings — *My bookings* (AD-LAY-05 · AD-STATE-01 … 03 · P3.BKG.03 · add-staff-booking spec "My bookings and
// Today list the barber's own bookings" · task 8.2): the caller's bookings as a barber, grouped by date — each
// card the time, the customer's name for the booking, the services and the Home / Online flags and the status
// — with *New booking* as the page's primary action and the card opening the booking. While loading: skeleton
// cards; none: the empty state; a failed first load: the error state with Retry.

function groupByDate(bookings: readonly BookingDto[]): [string, BookingDto[]][] {
  const groups = new Map<string, BookingDto[]>();
  for (const booking of bookings) {
    groups.set(booking.business_date, [...(groups.get(booking.business_date) ?? []), booking]);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function BookingsScreen() {
  const t = useTranslations('booking.mine');
  const locale = useLocale() as 'my' | 'en';
  const format = useFormat('BookingsScreen');
  const router = useGuardedRouter();
  const now = useNow();
  const bookings = useMyBookings();
  const create = () =>
    openBookingDrawer(router, {
      pathname: window.location.pathname,
      search: window.location.search,
    });
  const groups = groupByDate(bookings.data ?? []);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-4" data-testid="bookings-screen">
      <title>{t('title')}</title>
      <StaffOfflineBanner />
      <PageHeader
        title={t('title')}
        subtitle={<DateText value={todayMmt(now)} weekday />}
        primary={{ label: t('new'), onPress: create }}
      />
      {bookings.data === undefined && bookings.isError ? (
        <ErrorState problem={screenProblem(bookings.error)} onRetry={() => bookings.refetch()} />
      ) : bookings.data !== undefined && groups.length === 0 ? (
        <EmptyState title={t('empty.title')} body={t('empty.body')} />
      ) : bookings.data === undefined ? (
        <CardList rows={[]} loading rowKey={() => ''} card={() => ({ fields: [null] })} />
      ) : (
        groups.map(([date, rows]) => (
          <section
            key={date}
            className="grid gap-2"
            aria-label={date}
            data-testid={`bookings-${date}`}
          >
            <h2 className="text-lg font-semibold">
              <DateText value={date} weekday relativeDay />
            </h2>
            <CardList
              rows={rows}
              rowKey={(booking) => booking.id}
              onRowPress={(booking) => router.push(`/bookings/${booking.id}`)}
              card={(booking) => ({
                fields: [
                  <span key="title" className="font-numeric">
                    {formatTime(booking.starts_at as Instant, format)} · {booking.customer_name}
                  </span>,
                  servicesText(booking, locale),
                  <span key="flags" className="flex flex-wrap items-center gap-2">
                    <StatusBadge table="bookings" code={booking.status} />
                    {booking.location_type === LocationType.HOME && (
                      <FlagChip flag="home_service" />
                    )}
                    {booking.channel === BookingChannel.ONLINE && (
                      <FlagChip flag="online_booking" />
                    )}
                  </span>,
                ],
              })}
            />
          </section>
        ))
      )}
    </div>
  );
}
