'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BookingStatus,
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

import { BarberView } from '../../../../components/calendar/BarberView';
import { CalendarFilters } from '../../../../components/calendar/CalendarFilters';
import { CalendarGrid } from '../../../../components/calendar/CalendarGrid';
import { CalendarList } from '../../../../components/calendar/CalendarList';
import type { ColumnActions } from '../../../../components/calendar/CalendarColumn';
import { ClosureBanner } from '../../../../components/calendar/ClosureBanner';
import { EmployeeChips } from '../../../../components/calendar/EmployeeChips';
import { SlotLayer } from '../../../../components/calendar/SlotLayer';
import { ViewSwitch } from '../../../../components/calendar/ViewSwitch';
import { WeekView } from '../../../../components/calendar/WeekView';
import { openBookingDrawer } from '../../../../lib/booking/open';
import { useBranches } from '../../../../lib/branches/queries';
import {
  canCreate,
  canOpen,
  holdsAnyBooking,
  holdsBookingAt,
} from '../../../../lib/calendar/access';
import {
  type ColumnEntry,
  type ColumnModel,
  branchNamer,
  dayModelOf,
} from '../../../../lib/calendar/day-model';
import { applyFilters, feedParams } from '../../../../lib/calendar/filters';
import { type Axis, minuteOf } from '../../../../lib/calendar/layout';
import { listRows } from '../../../../lib/calendar/list-rows';
import { bookingDetailAddress } from '../../../../lib/calendar/open';
import { phoneColumnId, swipeStep } from '../../../../lib/calendar/phone';
import {
  useCalendarFeed,
  useCalendarNames,
  useCalendarRoster,
  usePrefetchAdjacentDays,
} from '../../../../lib/calendar/queries';
import { BOOKING_CHANGE_EVENTS, calendarRealtimeMap } from '../../../../lib/calendar/realtime';
import { rangeModelOf } from '../../../../lib/calendar/range-model';
import { slotCellsOf } from '../../../../lib/calendar/slot-cells';
<<<<<<< HEAD
import { type CalendarView, calendarUrl, parseCalendarUrl } from '../../../../lib/calendar/url-state';
import { HighlightProvider, isOtherActor, useHighlight } from '../../../../lib/calendar/use-highlight';
=======
import {
  type CalendarView,
  calendarUrl,
  parseCalendarUrl,
} from '../../../../lib/calendar/url-state';
>>>>>>> feature/add-booking-calendar-views/b3
import { employeeOf, paramsOf } from '../../../../lib/calendar/view-state';
import { stepOf, weekOf as weekDates } from '../../../../lib/calendar/week';
import { useLeaveTypes } from '../../../../lib/leave-types/queries';
import { bookingInAddress } from '../../../../lib/booking/address';
import { announceChangedElsewhere } from '../../../../lib/booking/changed-elsewhere';
import { useRealtime } from '../../../../lib/realtime/use-realtime';
import { screenProblem } from '../../../../lib/pos/problem';
import { defaultBranchId, useBranch } from '../../../../lib/session/branch';
import { useCan } from '../../../../lib/session/grants';
import { MainQueryState, RefusedPage } from '../../../../lib/session/main-query-state';
import { useMe } from '../../../../lib/session/use-me';

// /calendar?branch=&date=&view=&employee=&scope=&barbers=&status= — the Day view of add-booking-calendar and the
// Week, Barber and List views of add-booking-calendar-views (design D2 – D5 · spec "Calendar menu entry and address",
// "Calendar day view …", "Calendar week view …", "Calendar barber view …", "Calendar list view …", "Calendar barber
// and status filters" · AD-CAL-01 · AD-CAL-06 · AD-LAY-05 · AD-STATE-01 … 04): the header with the view switch, the
// previous and next day (week in the Week view), a date input and Today; the filters; and the view. The branch is
// the branch context; everything the user chose stays in the address. The data is loaded again on open, focus,
// reconnect and every 5 minutes (queries.ts); the previous grid stays on screen during a refetch.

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
  const { view } = url;
  const own = me?.employee.id ?? null;
  const configured = me?.settings['booking.slot_interval_minutes'];
  const interval = typeof configured === 'number' ? configured : DEFAULT_INTERVAL;
  const advance = me?.settings['booking.advance_window_days'];
  const windowDays = typeof advance === 'number' ? advance : DEFAULT_WINDOW_DAYS;
  const wide = useMinWidth(TABLET);
  // The phone shows one column; the chip the user pressed, until the column is gone (AD-CAL-07 · owner CAL-2).
  const [chosen, setChosen] = useState<string | null>(null);
  const [swipeFrom, setSwipeFrom] = useState<{ x: number; y: number } | null>(null);
  // The drawer's `employee=` parameter replaces the view's own when the drawer closes (add-staff-booking D12), so
  // the employee of the Week view is kept here and written back.
  const [lastEmployee, setLastEmployee] = useState<string | null>(null);
  useEffect(() => {
    if (url.employee !== null) setLastEmployee(url.employee);
  }, [url.employee]);

  const allowed = holdsAnyBooking(can);
  const barberView = url.barberView;
  const statuses = url.status;
  const includeCancelled = feedParams(statuses).include_cancelled;
  // The employee select needs the picker; the Barber view reads it without a branch (P1.EMP.09).
  const names = useCalendarNames(
    { ...(branchId === null || barberView ? {} : { branch_id: branchId }), date },
    allowed && (branchId !== null || barberView),
  );
  const oneEmployee = view === 'week' || barberView;
  const employeeId = oneEmployee
    ? employeeOf(url.employee ?? lastEmployee, names.data ?? [], own)
    : null;
  const params =
    branchId === null
      ? null
      : paramsOf({ view, barberView, branchId, employeeId, date, includeCancelled });
  const feed = useCalendarFeed(params ?? { from: date, to: date }, allowed && params !== null);
  const roster = useCalendarRoster(params ?? { from: date, to: date }, allowed && params !== null);
  const leaveTypes = useLeaveTypes(false, allowed);
  const allBranches = useBranches(allowed);
  usePrefetchAdjacentDays(
    params ?? { from: date, to: date },
    allowed &&
      params !== null &&
      view !== 'week' &&
      feed.data !== undefined &&
      roster.data !== undefined,
  );

  // Realtime (AD-RT-01 · AD-RT-02 · design D6 / D7): the events refetch through the map; another person's booking
  // change is marked for 2,000 ms and announced after the refetch, and a change to the booking whose drawer is open
  // is handed to the drawer. The viewer's own change is neither marked nor announced.
  const highlight = useHighlight();
  const [announced, setAnnounced] = useState<string | null>(null);
  const meUserId = me?.user.id;
  const drawerBooking = bookingInAddress(search);
  useRealtime(
    calendarRealtimeMap({
      onBooking: (envelope) => {
        const id = envelope.entity_id;
        if (id === null || !isOtherActor(envelope.actor_user_id, meUserId)) return;
        highlight.mark(id);
        setAnnounced(id);
        if (id === drawerBooking && BOOKING_CHANGE_EVENTS.includes(envelope.event)) {
          announceChangedElsewhere(id);
        }
      },
    }),
  );
  const announcedItem =
    announced === null
      ? undefined
      : feed.data?.find((item) => !item.redacted && item.id === announced);
  const live =
    announcedItem === undefined || announcedItem.redacted
      ? ''
      : t('live.updated', {
          time: formatTime(announcedItem.starts_at, { locale }),
          name: announcedItem.customer_name,
        });

  // What the address says now; a change writes the whole of it, so nothing the user chose is lost.
  const state = {
    date,
    view,
    employee: employeeId ?? url.employee,
    barberView,
    barbers: url.barbers,
    status: statuses,
  };
  const go = (change: Partial<typeof state>) => {
    if (branchId !== null) router.replace(calendarUrl({ branch: branchId, ...state, ...change }));
  };

  // The address always carries the branch and the date (AD-STATE-04), and the employee while one is shown.
  const wantedAddress =
    branchId === null
      ? null
      : calendarUrl({
          branch: branchId,
          date,
          view,
          employee: oneEmployee ? (employeeId ?? url.employee) : url.employee,
          barberView,
          barbers: url.barbers,
          status: statuses,
        });
  const missing =
    url.branch !== branchId ||
    url.date !== date ||
    (oneEmployee && employeeId !== null && url.employee !== employeeId);
  const redirect = branchId === null || !missing ? null : wantedAddress;
  useEffect(() => {
    if (redirect !== null) router.replace(redirect);
  }, [redirect, router]);

  if (!allowed) return <RefusedPage code="forbidden" />;

  const move = (next: BusinessDate) => go({ date: next });
  const branchName = branch === null ? '' : localized(branch, 'name', locale);
  const people = names.data ?? [];
  const nameOf = (id: string): string =>
    people.find((person) => person.id === id)?.display_name ?? '';
  const employeeOptions =
    names.data === undefined
      ? null
      : [...people]
          .sort((a, b) => a.employee_code.localeCompare(b.employee_code))
          .map((person) => ({ id: person.id, name: person.display_name }));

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

  const emptyDay = (
    <EmptyState
      title={t('empty.day', { branch: branchName, date: formatDate(date, { locale }) })}
    />
  );
  let body;
  let barberOptions: { id: string; name: string }[] | null = null;
  if (branchId === null) {
    body = emptyDay;
  } else if (names.data === undefined && names.isError) {
    body = failed(names.error, () => names.refetch());
  } else if (feed.data === undefined && feed.isError) {
    body = failed(feed.error, () => feed.refetch());
  } else if (roster.data === undefined && roster.isError) {
    body = failed(roster.error, () => roster.refetch());
  } else if (
    feed.data === undefined ||
    roster.data === undefined ||
    names.data === undefined ||
    params === null
  ) {
    body = <Skeleton shape="row" count={8} />;
  } else {
    const who = { employeeId: own, can };
    const branchList = allBranches.data ?? me?.branches_in_scope ?? [];
    const filtered = applyFilters(
      { shifts: roster.data.items, items: feed.data },
      // One employee on screen (Week, Barber): the barber filter has nothing to narrow.
      { barbers: oneEmployee ? [] : url.barbers, statuses },
    );
    const common = {
      date,
      interval,
      locale,
      leaves: roster.data.leaves,
      people,
      leaveTypes: leaveTypes.data ?? [],
      branches: branchList,
    };
    const closure = roster.data.closures.find(
      (entry) => entry.branch_id === branchId && entry.date === date,
    );
    const notice =
      closure === undefined
        ? null
        : locale === 'my'
          ? (closure.notice_mm ?? closure.notice_en ?? null)
          : (closure.notice_en ?? closure.notice_mm ?? null);
    const closedTitle = t('closed.title', {
      branch: branchName,
      date: formatDate(date, { locale }),
    });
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
        ? (notice ?? closedTitle)
        : state === 'outsideWindow'
          ? tError('outside_window')
          : state === 'past'
            ? t('slot.past')
            : state === 'onLeave'
              ? t('slot.onLeave')
              : t('slot.offShift');
    const slotsOf = (column: ColumnModel, axis: Axis) => {
      const slotDate = column.date ?? date;
      if (!canCreate(column.column, branchId, who)) return null;
      const columnEmployee = column.column.employee_id;
      return (
        <SlotLayer
          cells={slotCellsOf({
            employeeId: columnEmployee,
            branchId,
            date: slotDate,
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
          onBook={(cell) =>
            openBookingDrawer(router, page, { employeeId: columnEmployee, startsAt: cell.startsAt })
          }
        />
      );
    };
    const nowMinute = minuteOf(toMmtIso(now), today);

    if (view === 'list') {
      const rows = listRows(filtered.items, { branchId: barberView ? null : branchId });
      const everyone = dayModelOf({
        ...common,
        branchId,
        shifts: roster.data.items,
        items: feed.data,
      });
      barberOptions = barberView
        ? null
        : everyone.columns.map((column) => ({
            id: column.column.employee_id,
            name: column.column.display_name ?? t('column.unassigned'),
          }));
      body = (
        <CalendarList
          rows={rows}
          locale={locale}
          userId={me?.user.id ?? ''}
          barberView={barberView}
          employeeName={nameOf}
          branchName={branchNamer(branchList, locale)}
          canOpen={(row) => canOpen(row, who)}
          onOpen={(row) => router.push(bookingDetailAddress(page, row.id))}
        />
      );
    } else if (oneEmployee) {
      const dates = view === 'week' ? weekDates(date) : [date];
      const model = rangeModelOf({
        ...common,
        dates,
        employeeId: employeeId ?? '',
        person: people.find((person) => person.id === employeeId) ?? null,
        branchId: barberView ? null : branchId,
        shifts: filtered.shifts,
        items: filtered.items,
      });
      const View = barberView ? BarberView : WeekView;
      body =
        model.axis === null ? (
          emptyDay
        ) : (
          <View
            model={model}
            locale={locale}
            today={today}
            nowMinute={nowMinute}
            actions={actionsOf}
            {...(barberView
              ? {}
              : {
                  slotLayer: (column: ColumnModel) =>
                    model.axis === null ? null : slotsOf(column, model.axis),
                })}
          />
        );
    } else {
      const everyone = dayModelOf({
        ...common,
        branchId,
        shifts: roster.data.items,
        items: feed.data,
      });
      barberOptions = everyone.columns.map((column) => ({
        id: column.column.employee_id,
        name: column.column.display_name ?? t('column.unassigned'),
      }));
      const model = dayModelOf({
        ...common,
        branchId,
        shifts: filtered.shifts,
        items: filtered.items,
      });
      const columnOf = phoneColumnId(
        model.columns.map((entry) => entry.column),
        chosen,
        own,
      );
      const shown = wide
        ? model.columns
        : model.columns.filter((column) => column.column.employee_id === columnOf);
      body =
        model.axis === null ? (
          emptyDay
        ) : (
          <>
            {closure === undefined ? null : <ClosureBanner title={closedTitle} notice={notice} />}
            {wide ? null : (
              <EmployeeChips
                chips={model.columns.map((column) => ({
                  id: column.column.employee_id,
                  name: column.column.display_name ?? t('column.unassigned'),
                }))}
                selected={columnOf}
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
                nowMinute={date === today ? nowMinute : null}
                actions={actionsOf}
                slotLayer={(column) => (model.axis === null ? null : slotsOf(column, model.axis))}
              />
            </div>
          </>
        );
    }
  }

  const step = stepOf(view);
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
      <ViewSwitch
        view={view}
        onView={(next: CalendarView) =>
          go({ view: next, ...(next === 'week' ? { employee: employeeId ?? lastEmployee } : {}) })
        }
        employees={employeeOptions}
        employee={employeeId}
        onEmployee={(id) => {
          setLastEmployee(id);
          go({ employee: id });
        }}
        barberView={barberView}
        onBarberView={(on) => go({ barberView: on, employee: employeeId ?? lastEmployee })}
      />
      <CalendarFilters
        barbers={url.barbers}
        barberOptions={oneEmployee ? null : barberOptions}
        statuses={statuses}
        onBarbers={(ids) => go({ barbers: ids })}
        onStatuses={(next: readonly BookingStatus[]) => go({ status: next })}
      />
      <div className="flex flex-wrap items-center gap-2" data-testid="calendar-nav">
        <Button
          variant="secondary"
          iconOnly
          icon={<ChevronLeft aria-hidden />}
          aria-label={tCommon('action.previous')}
          onClick={() => move(plusDays(date, -step))}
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
          onClick={() => move(plusDays(date, step))}
          data-testid="calendar-next"
        />
        <Button variant="secondary" onClick={() => move(today)} data-testid="calendar-today">
          {tCommon('date.today')}
        </Button>
      </div>
      {/* The polite live region (AD-A11Y-04): what changed, after the refetch. */}
      <div role="status" aria-live="polite" className="sr-only" data-testid="calendar-live">
        {live}
      </div>
      <HighlightProvider value={highlight.marked}>{body}</HighlightProvider>
    </div>
  );
}
