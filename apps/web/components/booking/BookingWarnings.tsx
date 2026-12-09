'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import type { WarningDto } from '@point/shared';
import { DataText, DateText } from '@point/ui';

import { bookingWarningsOf } from '../../lib/booking/warnings';

// The bookings a configuration write leaves behind (add-booking-config-warnings spec "The screen that saved lists
// the booking warnings under its form" · design D7 · D-BKG-19 · AD-FORM-04 · AD-FMT-02 / 03 · AD-L10N-01): an alert
// in the warning tone with the text of the code (`warning.<code>`, plural on `params.count`) and one line per
// booking — `05/Oct/2026 4:00 PM`, on the eligibility screen the barber and the service, then *Open booking* to
// `/bookings/<id>`. Nothing without a booking warning. A list cut at 1,000 items shows the lines it was given.
// Nothing here changes a booking; the customer is never part of an item (owner BW5).

export interface BookingWarningNames {
  readonly employee: (id: string) => string | undefined;
  readonly service: (id: string) => string | undefined;
}

export function BookingWarnings({
  warnings,
  names,
}: Readonly<{ warnings: readonly WarningDto[]; names?: BookingWarningNames }>) {
  const t = useTranslations('warning');
  const found = bookingWarningsOf(warnings);
  if (found.length === 0) return null;
  return (
    <div className="grid gap-3" data-testid="booking-warnings">
      {found.map((warning) => (
        <div
          key={warning.code}
          role="status"
          className="grid gap-2 rounded-md border border-warning p-3 text-sm"
          data-testid={`booking-warning-${warning.code}`}
        >
          <p className="font-semibold">{t(warning.code, { count: warning.params.count })}</p>
          <ul className="grid gap-1">
            {warning.items.map((item) => {
              const employee = names?.employee(item.employee_id);
              const service =
                item.service_id === undefined ? undefined : names?.service(item.service_id);
              return (
                <li
                  key={`${item.booking_id}|${item.service_id ?? ''}`}
                  data-testid="booking-warning-line"
                >
                  <DateText value={item.starts_at} mode="datetime" />
                  {employee === undefined ? null : (
                    <>
                      {' · '}
                      <DataText>{employee}</DataText>
                    </>
                  )}
                  {service === undefined ? null : (
                    <>
                      {' · '}
                      <DataText>{service}</DataText>
                    </>
                  )}
                  {' · '}
                  <Link className="underline" href={`/bookings/${item.booking_id}`}>
                    {t('open_booking')}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
