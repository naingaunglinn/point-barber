'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BusinessDate,
  formatDate,
  formatTime,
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
  TABLET,
  useGuardedRouter,
  useMinWidth,
  useNow,
} from '@point/ui';

import { CalendarGrid } from '../../../../components/calendar/CalendarGrid';
import { ClosureBanner } from '../../../../components/calendar/ClosureBanner';
import { EmployeeChips } from '../../../../components/calendar/EmployeeChips';
import { SlotLayer } from '../../../../components/calendar/SlotLayer';
import { openBookingDrawer } from '../../../../lib/booking/open';
import { useBranches } from '../../../../lib/branches/queries';
import {
  canCreate,
  canOpen,
  holdsAnyBooking,
  holdsBookingAt,
} from '../../../../lib/calendar/access';
import { type ColumnEntry, dayModelOf } from '../../../../lib/calendar/day-model';
import type { ColumnActions } from '../../../../components/calendar/CalendarColumn';
import { minuteOf } from '../../../../lib/calendar/layout';
import { bookingDetailAddress } from '../../../../lib/calendar/open';
import { phoneColumnId, swipeStep } from '../../../../lib/calendar/phone';
import {
  useCalendarFeed,
  useCalendarNames,
  useCalendarRoster,
  usePrefetchAdjacentDays,
} from '../../../../lib/calendar/queries';
import { slotCellsOf } from '../../../../lib/calendar/slot-cells';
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
const DEFAULT_WINDOW_DAYS = 14;

export function CalendarScreen() {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const tError = useTranslations('error');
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
  const advance = me?.settings['booking.advance_window_days'];
  const windowDays = typeof advance === 'number' ? advance : DEFAULT_WINDOW_DAYS;
  const wide = useMinWidth(TABLET);
  // The phone shows one column; the chip the user pressed, until the column is gone (AD-CAL-07 · owner CAL-2).
  const [chosen, setChosen] = useState<string | null>(null);
  const [swipeFrom, setSwipeFrom] = useState<{ x: number; y: number } | null>(null);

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
    const own = me?.employee.id ?? null;
    const who = { employeeId: own, can };
    const phoneColumn = phoneColumnId(
      model.columns.map((entry) => entry.column),
      chosen,
      own,
    );
    const shown = wide
      ? model.columns
      : model.columns.filter((column) => column.column.employee_id === phoneColumn);
    const closure = roster.data.closures.find(
      (entry) => entry.branch_id === branchId && entry.date === date,
    );
    const notice =
      closure === undefined
        ? null
        : locale === 'my'
          ? (closure.notice_mm ?? closure.notice_en ?? null)
          : (closure.notice_en ?? closure.notice_mm ?? null);
    const book = (employeeId: string, startsAt: string) =>
      openBookingDrawer(
        router,
        { pathname, search: `?${search.toString()}` },
        { employeeId, startsAt },
      );
    const page = { pathname, search: `?${search.toString()}` };
    // A block opens the detail drawer where the caller may read the booking (P3.BKG.05); else it is not a control.
    const actionsOf = (entry: ColumnEntry): ColumnActions => {
      if (entry.kind === 'booking') {
        return canOpen(entry.item, who)
          ? { openBooking: () => router.push(bookingDetailAddress(page, entry.item.id)) }
          : {};
      }
      if (entry.kind === 'away' && !entry.item.redacted && canOpen(entry.item, who)) {
        const { id } = entry.item;
        return { openAway: () => router.push(bookingDetailAddress(page, id)) };
      }
      return {};
    };
    const reasonOf = (state: string): string =>
      state === 'closed'
        ? (notice ?? t('closed.title', { branch: branchName, date: formatDate(date, { locale }) }))
        : state === 'outsideWindow'
          ? tError('outside_window')
          : state === 'past'
            ? t('slot.past')
            : state === 'onLeave'
              ? t('slot.onLeave')
              : t('slot.offShift');
    body =
      model.axis === null ? (
        <EmptyState
          title={t('empty.day', { branch: branchName, date: formatDate(date, { locale }) })}
        />
      ) : (
        <>
          {closure === undefined ? null : (
            <ClosureBanner
              title={t('closed.title', { branch: branchName, date: formatDate(date, { locale }) })}
              notice={notice}
            />
          )}
          {wide ? null : (
            <EmployeeChips
              chips={model.columns.map((column) => ({
                id: column.column.employee_id,
                name: column.column.display_name ?? t('column.unassigned'),
              }))}
              selected={phoneColumn}
              onSelect={setChosen}
            />
          )}
          <div
            data-testid="calendar-swipe"
            style={{ touchAction: 'pan-y' }}
            onPointerDown={(event) => setSwipeFrom({ x: event.clientX, y: event.clientY })}
            onPointerUp={(event) => {
              if (swipeFrom === null || wide) return;
              const step = swipeStep(event.clientX - swipeFrom.x, event.clientY - swipeFrom.y);
              setSwipeFrom(null);
              if (step !== 0) move(plusDays(date, step));
            }}
            onPointerCancel={() => setSwipeFrom(null)}
          >
            <CalendarGrid
              axis={model.axis}
              columns={shown}
              locale={locale}
              nowMinute={date === today ? minuteOf(toMmtIso(now), date) : null}
              actions={actionsOf}
              slotLayer={(column) => {
                const { axis } = model;
                if (axis === null || !canCreate(column.column, branchId, who)) return null;
                const employeeId = column.column.employee_id;
                return (
                  <SlotLayer
                    cells={slotCellsOf({
                      employeeId,
                      branchId,
                      date,
                      axis,
                      now,
                      today,
                      windowDays,
                      closures: roster.data.closures,
                      shifts: roster.data.items,
                      leaves: roster.data.leaves,
                      items: feed.data,
                    })}
                    label={(cell) =>
                      `${formatTime(cell.startsAt.slice(11, 16), { locale })} · ${column.column.display_name ?? ''}`
                    }
                    reasonOf={(cell) => reasonOf(cell.state)}
                    onBook={(cell) => book(employeeId, cell.startsAt)}
                  />
                );
              }}
            />
          </div>
        </>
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
