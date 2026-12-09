'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BusinessDate,
  formatDate,
  localized,
  plusDays,
  toMmtIso,
  todayMmt,
} from '@point/shared';
import {
  ALL_BRANCHES,
  Button,
  DateInput,
  EmptyState,
  ErrorState,
  PageHeader,
  Skeleton,
  useGuardedRouter,
  useNow,
} from '@point/ui';

import { CalendarGrid } from '../../../../components/calendar/CalendarGrid';
import { useBranches } from '../../../../lib/branches/queries';
import { holdsAnyBooking, holdsBookingAt } from '../../../../lib/calendar/access';
import { dayModelOf } from '../../../../lib/calendar/day-model';
import { minuteOf } from '../../../../lib/calendar/layout';
import {
  useCalendarFeed,
  useCalendarNames,
  useCalendarRoster,
  usePrefetchAdjacentDays,
} from '../../../../lib/calendar/queries';
import { calendarUrl, parseCalendarUrl } from '../../../../lib/calendar/url-state';
import { useLeaveTypes } from '../../../../lib/leave-types/queries';
import { screenProblem } from '../../../../lib/pos/problem';
import { defaultBranchId, useBranch } from '../../../../lib/session/branch';
import { useCan } from '../../../../lib/session/grants';
import { MainQueryState, RefusedPage } from '../../../../lib/session/main-query-state';
import { useMe } from '../../../../lib/session/use-me';

// /calendar?branch=&date= — the Day view (add-booking-calendar design D7 · spec "Calendar menu entry and address" ·
// "Calendar day view …" · AD-CAL-01 · AD-LAY-05 · AD-STATE-01 … 04): the header with the previous and next day, a
// date input and Today; one column per employee working at the branch, the hatched time off shift, leave, the
// bookings, the busy time at other branches and the current-time line. The branch is the branch context; the
// branch and the date stay in the address. The data is loaded again on open, focus, reconnect and every 5 minutes
// (queries.ts); the previous grid stays on screen during a refetch, so nothing jumps.

const DEFAULT_INTERVAL = 15;

export function CalendarScreen() {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const can = useCan();
  const me = useMe().data;
  const context = useBranch();
  const router = useGuardedRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const now = useNow();
  const today = todayMmt(now);

  const url = parseCalendarUrl(search);
  const branches = (me?.branches_in_scope ?? []).filter((branch) => holdsBookingAt(can, branch.id));
  const wanted = url.branch ?? (context.branchId === ALL_BRANCHES ? null : context.branchId);
  const fallback = me === undefined ? undefined : defaultBranchId(me);
  const branch =
    branches.find((candidate) => candidate.id === wanted) ??
    branches.find((candidate) => candidate.id === fallback) ??
    branches[0] ??
    null;
  const branchId = branch?.id ?? null;
  const date = url.date ?? today;
  const configured = me?.settings['booking.slot_interval_minutes'];
  const interval = typeof configured === 'number' ? configured : DEFAULT_INTERVAL;

  // The address always carries the branch and the date (AD-STATE-04).
  useEffect(() => {
    if (branchId === null || (url.branch === branchId && url.date === date)) return;
    router.replace(calendarUrl({ branch: branchId, date }));
  }, [branchId, date, router, url.branch, url.date]);

  const allowed = holdsAnyBooking(can);
  const params = branchId === null ? null : { branch_id: branchId, from: date, to: date };
  const feed = useCalendarFeed(params ?? { from: date, to: date }, allowed && params !== null);
  const roster = useCalendarRoster(params ?? { from: date, to: date }, allowed && params !== null);
  const names = useCalendarNames(
    { ...(branchId === null ? {} : { branch_id: branchId }), date },
    allowed && branchId !== null,
  );
  const leaveTypes = useLeaveTypes(false, allowed);
  const allBranches = useBranches(allowed);
  usePrefetchAdjacentDays(
    params ?? { from: date, to: date },
    allowed && params !== null && feed.data !== undefined && roster.data !== undefined,
  );

  if (!allowed) return <RefusedPage code="forbidden" />;

  const move = (next: BusinessDate) => {
    if (branchId !== null) router.replace(calendarUrl({ branch: branchId, date: next }));
  };
  const branchName = branch === null ? '' : localized(branch, 'name', locale);

  const failed = (error: unknown, retry: () => void | Promise<unknown>) => {
    const { code, request_id } = screenProblem(error);
    return (
      <MainQueryState error={error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={retry}
        />
      </MainQueryState>
    );
  };

  let body;
  if (branchId === null) {
    body = (
      <EmptyState
        title={t('empty.day', { branch: branchName, date: formatDate(date, { locale }) })}
      />
    );
  } else if (feed.data === undefined && feed.isError) {
    body = failed(feed.error, () => feed.refetch());
  } else if (roster.data === undefined && roster.isError) {
    body = failed(roster.error, () => roster.refetch());
  } else if (names.data === undefined && names.isError) {
    body = failed(names.error, () => names.refetch());
  } else if (feed.data === undefined || roster.data === undefined || names.data === undefined) {
    body = <Skeleton shape="row" count={8} />;
  } else {
    const model = dayModelOf({
      date,
      branchId,
      interval,
      locale,
      shifts: roster.data.items,
      leaves: roster.data.leaves,
      items: feed.data,
      people: names.data,
      leaveTypes: leaveTypes.data ?? [],
      branches: allBranches.data ?? me?.branches_in_scope ?? [],
    });
    body =
      model.axis === null ? (
        <EmptyState
          title={t('empty.day', { branch: branchName, date: formatDate(date, { locale }) })}
        />
      ) : (
        <CalendarGrid
          axis={model.axis}
          columns={model.columns}
          locale={locale}
          nowMinute={date === today ? minuteOf(toMmtIso(now), date) : null}
        />
      );
  }

  return (
    <div className="grid w-full gap-4" data-testid="calendar-screen">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        subtitle={
          <span id="calendar-date" data-testid="calendar-date">
            {formatDate(date, { locale, weekday: true })}
            {branchName === '' ? '' : ` · ${branchName}`}
          </span>
        }
      />
      <div className="flex flex-wrap items-center gap-2" data-testid="calendar-nav">
        <Button
          variant="secondary"
          iconOnly
          icon={<ChevronLeft aria-hidden />}
          aria-label={tCommon('action.previous')}
          onClick={() => move(plusDays(date, -1))}
          data-testid="calendar-prev"
        />
        <DateInput
          value={date}
          onChange={(next) => {
            if (next !== null) move(next);
          }}
          aria-labelledby="calendar-date"
        />
        <Button
          variant="secondary"
          iconOnly
          icon={<ChevronRight aria-hidden />}
          aria-label={tCommon('action.next')}
          onClick={() => move(plusDays(date, 1))}
          data-testid="calendar-next"
        />
        <Button variant="secondary" onClick={() => move(today)} data-testid="calendar-today">
          {tCommon('date.today')}
        </Button>
      </div>
      {body}
    </div>
  );
}
