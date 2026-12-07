import { useTranslations } from 'next-intl';

import { formatTime, type PublicHoursRow } from '@point/shared';

import { hoursRuns } from '../../lib/site/hours-summary';

// The opening hours in the head of a branch page (FE-BR-01 · FE-BR-02 · owner 07/Dec/2026): the weekdays that share
// the same hours, as text in the server HTML, so the first paint of the page already says when the branch is open.
// The live "Open now / Closed" line is drawn next to it by the browser (`OpenStatus`); this text has no clock. Every
// word is one the hours table already uses: the weekday names, "Closed" and the 12-hour times.
export function HoursSummary({
  hours,
  locale,
}: Readonly<{ hours: readonly PublicHoursRow[]; locale: 'my' | 'en' }>) {
  const t = useTranslations('site.branch');
  const runs = hoursRuns(hours);
  if (runs.length === 0) return null;
  return (
    <ul data-slot="hours-summary" className="flex flex-col gap-1 text-base">
      {runs.map((run) => {
        const days =
          run.from === run.to
            ? t(`weekday.${String(run.from) as '1'}`)
            : `${t(`weekday.${String(run.from) as '1'}`)} – ${t(`weekday.${String(run.to) as '1'}`)}`;
        const times =
          run.times === null
            ? t('hours_closed')
            : `${formatTime(run.times.opensAt, { locale })} – ${formatTime(run.times.closesAt, { locale })}`;
        return (
          <li key={run.from}>
            {days} <span className="font-numeric">{times}</span>
          </li>
        );
      })}
    </ul>
  );
}
