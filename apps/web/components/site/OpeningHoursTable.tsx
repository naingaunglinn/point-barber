'use client';

import { useTranslations } from 'next-intl';

import { formatTime, isoWeekdayOf, businessDateOf, type PublicHoursRow } from '@point/shared';

import { useMmtNow } from '../../lib/site/use-mmt-now';
import { SectionHeading } from './SectionHeading';

const WEEK = [1, 2, 3, 4, 5, 6, 7] as const;

// The week of a branch (FE-BR-02 · D-PLT-05): seven rows, Monday first, today's row highlighted in Myanmar Time by
// the browser's clock (the server HTML has no "today", so a cached page is never wrong), "Closed" for a closed
// day and 12-hour times. A branch without hours shows "Hours not set" instead of the table.
export function OpeningHoursTable({
  hours,
  locale,
}: Readonly<{ hours: readonly PublicHoursRow[]; locale: 'my' | 'en' }>) {
  const t = useTranslations('site.branch');
  const now = useMmtNow();
  const today = now === null ? null : isoWeekdayOf(businessDateOf(now));
  return (
    <section aria-labelledby="hours-title" data-slot="opening-hours">
      <div className="mx-auto flex w-full max-w-[70rem] flex-col gap-4 px-4 py-8">
        <SectionHeading id="hours-title">{t('hours_title')}</SectionHeading>
        {hours.length === 0 ? (
          <p className="text-base text-muted-foreground">{t('hours_not_set')}</p>
        ) : (
          <table className="w-full max-w-xl border-collapse text-base">
            <tbody>
              {WEEK.map((day) => {
                const row = hours.find((candidate) => candidate.day_of_week === day);
                const open =
                  row !== undefined &&
                  !row.is_closed &&
                  row.opens_at !== null &&
                  row.closes_at !== null;
                const isToday = day === today;
                return (
                  <tr
                    key={day}
                    data-today={isToday ? 'true' : undefined}
                    aria-current={isToday ? 'date' : undefined}
                    className={
                      isToday
                        ? 'border-b border-border bg-muted font-semibold'
                        : 'border-b border-border'
                    }
                  >
                    <th scope="row" className="py-3 pe-4 ps-2 text-start font-medium">
                      {t(`weekday.${String(day) as '1'}`)}
                    </th>
                    <td className="py-3 pe-2 font-numeric">
                      {open
                        ? `${formatTime(row.opens_at, { locale })} – ${formatTime(row.closes_at, { locale })}`
                        : t('hours_closed')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
