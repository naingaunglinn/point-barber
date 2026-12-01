'use client';

import { useTranslations } from 'next-intl';

import { type ScheduleWarning, formatDate, formatTime } from '@point/shared';
import { DataText, useFormat } from '@point/ui';

// What a save left for the manager to look at (AD-SCH-01 · P2-RULE-08 · design D9): the BOOKED bookings that
// now lie outside the barber's shifts — date, time and branch, no customer data (the booking screens come with
// #36) — and the attended shifts a regeneration kept. Nothing was cancelled or moved.

export function PatternWarnings({
  warnings,
  branchName,
}: Readonly<{
  warnings: readonly ScheduleWarning[];
  /** The branch's name in the UI language. */
  branchName: (branchId: string) => string;
}>) {
  const t = useTranslations('schedule');
  const { locale } = useFormat('PatternWarnings');
  if (warnings.length === 0) return null;
  return (
    <section
      aria-label={t('pattern.warningsTitle')}
      className="grid gap-2 rounded-md border border-border p-3"
      data-testid="pattern-warnings"
    >
      <h2 className="text-base font-semibold">{t('pattern.warningsTitle')}</h2>
      {warnings.map((warning) =>
        warning.code === 'bookings_outside_shift' ? (
          <div key={warning.code} data-testid="pattern-warning-bookings" className="grid gap-1">
            <p>{t('warning.bookingsOutsideShift', { count: warning.items.length })}</p>
            <ul className="list-disc ps-5 text-sm">
              {warning.items.map((item) => (
                <li key={item.booking_id}>
                  {formatDate(item.starts_at, { locale })} ·{' '}
                  {formatTime(item.starts_at, { locale })}
                  {' · '}
                  <DataText>{branchName(item.branch_id)}</DataText>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <ul key={warning.code} data-testid="pattern-warning-attendance" className="grid gap-1">
            {warning.items.map((item) => (
              <li key={item.shift_id}>
                {t('warning.shiftKeptAttendance', {
                  date: formatDate(item.shift_date, { locale }),
                })}
              </li>
            ))}
          </ul>
        ),
      )}
    </section>
  );
}
