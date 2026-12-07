'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  ROSTER_MAX_DATES,
  formatDate,
  formatTime,
  localized,
  nextBusinessDate,
  plusDays,
  todayMmt,
} from '@point/shared';
import { DataText, EmptyState, ErrorState, PageHeader, Skeleton, useNow } from '@point/ui';

import { screenProblem } from '../../../../../lib/pos/problem';
import { useRealtime } from '../../../../../lib/realtime/use-realtime';
import { useMyShifts } from '../../../../../lib/schedule/queries';
import { myScheduleRealtimeMap } from '../../../../../lib/schedule/schedule-map';
import { MainQueryState } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /me/schedule — Me › My schedule (add-schedule-patterns spec "My schedule" · AD-NAV-02 · AD-STATE-01 … 03 ·
// D-PLT-05 · design D9 · task 6.5): the signed-in employee's own shifts from today to the generation horizon
// (`booking.advance_window_days` + 7 days — P2.SHF.02 answers at most 42 dates), grouped by date
// (`DD/MMM/YYYY`, weekday), each with the branch name and the 12-hour start and end, a date without a shift
// as a day off, and the branch closure notices of the date. It needs no permission code.

const DEFAULT_WINDOW_DAYS = 14;
/** Between the start and the end of a shift. */
const TO = ' – ';

export function MyScheduleScreen() {
  const t = useTranslations('schedule');
  const tMe = useTranslations('me.nav');
  const locale = useLocale() as Locale;
  const me = useMe().data;
  useRealtime(myScheduleRealtimeMap(me?.employee.id));
  const today = todayMmt(useNow());
  const configured = me?.settings['booking.advance_window_days'];
  const window = typeof configured === 'number' ? configured : DEFAULT_WINDOW_DAYS;
  const to = plusDays(today, Math.min(window + 7, ROSTER_MAX_DATES - 1));
  const shifts = useMyShifts(today, to);
  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((item) => item.id === id);
    return branch === undefined ? '' : localized(branch, 'name', locale);
  };

  let body;
  if (shifts.data === undefined && shifts.isError) {
    const { code, request_id } = screenProblem(shifts.error);
    body = (
      <MainQueryState error={shifts.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => shifts.refetch()}
        />
      </MainQueryState>
    );
  } else if (shifts.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else if (shifts.data.items.length === 0) {
    body = <EmptyState title={t('my.empty')} />;
  } else {
    const roster = shifts.data;
    const days: string[] = [];
    for (let day = today; day <= to; day = nextBusinessDate(day)) days.push(day);
    body = (
      <ol className="grid gap-3" data-testid="my-schedule-list">
        {days.map((day) => {
          const own = roster.items.filter((item) => item.shift_date === day);
          const closed = roster.closures.filter((closure) => closure.date === day);
          return (
            <li
              key={day}
              className="grid gap-1 rounded-md border border-border p-3"
              data-testid={`my-schedule-day-${day}`}
            >
              <h2 className="font-semibold">{formatDate(day, { locale, weekday: true })}</h2>
              {own.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid={`my-day-off-${day}`}>
                  {t('pattern.dayOff')}
                </p>
              ) : (
                own.map((item) => (
                  <p key={item.id} data-testid={`my-shift-${item.id}`}>
                    <DataText>{branchName(item.branch_id)}</DataText>
                    {' · '}
                    {formatTime(item.starts_at, { locale })}
                    {TO}
                    {formatTime(item.ends_at, { locale })}
                  </p>
                ))
              )}
              {closed.map((closure) => (
                <p
                  key={closure.branch_id}
                  className="text-sm text-muted-foreground"
                  data-testid={`my-closure-${day}`}
                >
                  {t('my.closed')} · <DataText>{branchName(closure.branch_id)}</DataText>
                  {' · '}
                  <DataText>
                    {locale === 'en' && closure.notice_en != null
                      ? closure.notice_en
                      : (closure.notice_mm ?? '')}
                  </DataText>
                </p>
              ))}
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <div className="grid w-full max-w-3xl gap-6" data-testid="my-schedule">
      <title>{tMe('schedule')}</title>
      <PageHeader title={tMe('schedule')} />
      {body}
    </div>
  );
}
