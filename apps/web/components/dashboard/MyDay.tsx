'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { z } from 'zod';

import { bookingSchema, formatTime, visitSchema } from '@point/shared';
import { ErrorState, Skeleton, useFormat } from '@point/ui';

import { servicesText } from '../../lib/booking/format';
import { useMyDashboard } from '../../lib/dashboard/queries';
import { useKyat } from '../../lib/earnings/money';
import { screenProblem } from '../../lib/pos/problem';

// *My day* (add-dashboards design D6 · AD-DSH-03 · P8.DSH.03 · D-DSH-03 · AD-PERM-05): the caller's own day only — shift,
// clock, the visit in progress, the next and the coming bookings, the visits finished today, the unread count and the
// requests waiting on them. The earnings block appears only when the answer carries `earnings` (the own-earnings flag is
// ON); nothing here names another employee's figure. Each section is parsed against its schema and left out when the
// answer does not fit it, so one odd member never blanks the screen.
const shiftSchema = z.object({ branch_id: z.string(), starts_at: z.string(), ends_at: z.string() });
const clockSchema = z.object({
  open_record: z.object({ clock_in_at: z.string() }).nullable().optional(),
});

export function MyDay() {
  const t = useTranslations('dashboard.myDay');
  const locale = useLocale() === 'my' ? 'my' : 'en';
  const format = useFormat('MyDay');
  const kyat = useKyat();
  const query = useMyDashboard();
  if (query.data === undefined && query.isError) {
    return <ErrorState problem={screenProblem(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data === undefined) return <Skeleton shape="card" count={2} />;
  const day = query.data;
  const shifts = z.array(shiftSchema).safeParse(day.shifts_today);
  const clock = clockSchema.safeParse(day.clock);
  const visit = visitSchema.safeParse(day.current_visit);
  const next = bookingSchema.safeParse(day.next_booking);
  const upcoming = z.array(bookingSchema).safeParse(day.upcoming_bookings);
  const clockedIn = clock.success ? clock.data.open_record?.clock_in_at : undefined;
  return (
    <div className="grid gap-4" data-testid="my-day">
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <section className="grid gap-1" data-testid="my-day-shift">
        <h3 className="text-sm text-muted-foreground">{t('shift')}</h3>
        {shifts.success && shifts.data.length > 0 ? (
          shifts.data.map((shift) => (
            <p key={`${shift.starts_at}-${shift.branch_id}`} className="font-numeric">
              {formatTime(shift.starts_at, { locale: format.locale })} –{' '}
              {formatTime(shift.ends_at, { locale: format.locale })}
            </p>
          ))
        ) : (
          <p>{t('noShift')}</p>
        )}
        <p data-testid="my-day-clock">
          {clockedIn === undefined
            ? t('notClockedIn')
            : t('clockedIn', { time: formatTime(clockedIn, { locale: format.locale }) })}
        </p>
      </section>
      {visit.success ? (
        <Link
          href={`/sales/${visit.data.sale.id}`}
          className="grid gap-1 rounded-lg border border-border p-4"
          data-testid="my-day-visit"
        >
          <span className="text-sm text-muted-foreground">{t('currentVisit')}</span>
          <span className="font-numeric">
            {formatTime(visit.data.started_at, { locale: format.locale })}
          </span>
        </Link>
      ) : null}
      <section className="grid gap-2" data-testid="my-day-bookings">
        <h3 className="text-sm text-muted-foreground">
          {next.success ? t('nextBooking') : t('upcoming')}
        </h3>
        {upcoming.success && upcoming.data.length > 0 ? (
          <ul className="grid gap-2">
            {upcoming.data.map((booking, index) => (
              <li key={booking.id}>
                <Link
                  href={`/bookings/${booking.id}`}
                  className="block rounded-lg border border-border p-3"
                  data-testid={index === 0 ? 'my-day-next-booking' : 'my-day-upcoming-booking'}
                >
                  <span className="font-numeric">
                    {formatTime(booking.starts_at, { locale: format.locale })}
                  </span>{' '}
                  · {booking.customer_name} · {servicesText(booking, locale)}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('noBookings')}</p>
        )}
      </section>
      <section className="grid gap-1">
        <p data-testid="my-day-finished">{t('finished', { count: day.completed_today_count })}</p>
        <p data-testid="my-day-unread">
          {t('unread')}: <span className="font-numeric">{day.unread_notifications}</span>
        </p>
        {day.pending.leave_requests > 0 ? (
          <p data-testid="my-day-pending-leave">
            {t('pendingLeave')}: <span className="font-numeric">{day.pending.leave_requests}</span>
          </p>
        ) : null}
      </section>
      {day.earnings_visible && day.earnings !== null ? (
        <section className="grid gap-1" data-testid="my-day-earnings">
          <h3 className="text-sm text-muted-foreground">{t('earnings')}</h3>
          <p className="font-numeric text-xl font-semibold">
            {kyat(day.earnings.today_sales_amount)}
          </p>
        </section>
      ) : null}
    </div>
  );
}
