'use client';

import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  BookingChannel,
  type BookingListFilter,
  type BookingListItem,
  type Instant,
  LocationType,
  type Mmk,
  formatTime,
  formatTimeRange,
  moneyFromWire,
  normalizeMyanmarText,
  sumMoney,
  todayMmt,
} from '@point/shared';
import {
  ALL_BRANCHES,
  CardList,
  DataTable,
  type CardFields,
  type DataTableColumn,
  DataText,
  DateText,
  DESKTOP,
  EmployeeChip,
  EmptyState,
  ErrorState,
  type FilterValue,
  FlagChip,
  PageHeader,
  Pagination,
  StatusBadge,
  TABLET,
  filterFromSearch,
  useFormat,
  useGuardedRouter,
  useMinWidth,
  useNow,
  usePagedList,
} from '@point/ui';

import { bookingDetailAddress } from '../../lib/booking/address';
import {
  type BookingListSort,
  bookingListSearchWith,
  knownStatuses,
  parseBookingListUrl,
} from '../../lib/booking/list-url';
import { fetchBookingsPage } from '../../lib/booking/bookings.queries';
import { openBookingDrawer } from '../../lib/booking/open';
import { holdsAnyBooking } from '../../lib/calendar/access';
import { useCalendarNames } from '../../lib/calendar/queries';
import { screenProblem } from '../../lib/pos/problem';
import { useBranch } from '../../lib/session/branch';
import { useCan } from '../../lib/session/grants';
import { MainQueryState, RefusedPage } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';
import { BookingListFilters } from './BookingListFilters';

// /bookings/list — the Bookings list (AD-BKG-08 · add-booking-list design D7 · spec "The Bookings list screen …"):
// P3.BKG.01 as a table from 768 px — Date · Time · Customer · Services · Barber · Channel · Status · Total, the
// Home / Online flags beside the customer, a totals row of the page — and as cards under a date heading below it.
// 25 rows a page with Previous / Next; a row or a card opens the booking detail drawer over the list. The filters
// — the search box (Zawgyi sent as Unicode), the date presets, the status chips, the barber, the channel and the
// Home switch — and the branch context are kept in the address, so Back and a shared link restore them. Without
// a `booking.*` code the forbidden page and no request. While the first page loads the skeleton shows after
// 400 ms; none: the empty state (with *New booking* for a `booking.create` holder); a failed first load: the error
// state with Retry. The page title is the screen's name (WCAG 2.4.2).

const SEARCH_DELAY_MS = 300;

/** The date the cards sit under (`Mon, 05/Oct/2026`) and its bookings, in the order of the answer. */
function groupByDate(rows: readonly BookingListItem[]): [string, BookingListItem[]][] {
  const groups = new Map<string, BookingListItem[]>();
  for (const row of rows)
    groups.set(row.business_date, [...(groups.get(row.business_date) ?? []), row]);
  return [...groups.entries()];
}

const isSort = (value: string): value is BookingListSort =>
  value === 'starts_at' || value === '-starts_at';

function BookingList() {
  const t = useTranslations('booking.list');
  const tNav = useTranslations('booking.nav');
  const locale = useLocale() as Locale;
  const format = useFormat('BookingListScreen');
  const router = useGuardedRouter();
  const search = useSearchParams();
  const now = useNow();
  const can = useCan();
  const me = useMe().data;
  const context = useBranch();
  const tablet = useMinWidth(TABLET);
  const desktop = useMinWidth(DESKTOP);

  const [initial] = useState(() => parseBookingListUrl(new URLSearchParams(search.toString())));
  const [filter, setFilter] = useState<FilterValue>(() => {
    const { q, from, to, status } = filterFromSearch(new URLSearchParams(search.toString()));
    return {
      ...(q === undefined ? {} : { q }),
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      ...(status === undefined ? {} : { status: knownStatuses(status) }),
    };
  });
  const [channel, setChannel] = useState<readonly BookingChannel[]>(initial.channel);
  const [home, setHome] = useState(initial.home);
  const [sort, setSort] = useState<BookingListSort>(initial.sort);
  const [attempt, setAttempt] = useState(0);

  // The branch is the branch context (AD-NAV-04). A link made for another branch the user may see is adopted as the
  // context; until the context has changed, the screen already reads that branch.
  const [pending, setPending] = useState<string | null>(
    initial.branch !== null &&
      (me?.branches_in_scope ?? []).some((branch) => branch.id === initial.branch)
      ? initial.branch
      : null,
  );
  useEffect(() => {
    if (pending === null) return;
    if (context.branchId === pending) setPending(null);
    else context.setBranchId(pending);
  }, [pending, context]);
  const branchValue = pending ?? context.branchId;
  const branchId = branchValue === ALL_BRANCHES ? null : branchValue;

  // The barber filter offers the employees of the branch (P1.EMP.09); another branch has other employees.
  const [chosen, setChosen] = useState<{
    readonly id: string | null;
    readonly branch: string | null;
  }>({
    id: initial.employee,
    branch: branchId,
  });
  const employee = chosen.branch === branchId ? chosen.id : null;
  const names = useCalendarNames(
    { ...(branchId === null ? {} : { branch_id: branchId }), date: todayMmt(now) },
    branchId !== null,
  );
  const barbers = (names.data ?? []).map((person) => ({
    id: person.id,
    name: person.display_name,
  }));

  // The request follows the box 300 ms after the last key, as Unicode (AD-L10N-07; nothing is saved).
  const [q, setQ] = useState(() => normalizeMyanmarText(filter.q ?? '').text.trim());
  useEffect(() => {
    const timer = setTimeout(
      () => setQ(normalizeMyanmarText(filter.q ?? '').text.trim()),
      SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [filter.q]);

  // `branch`, `employee`, `channel`, `home` and `sort` next to the filter bar's own members (AD-LIST-05).
  useEffect(() => {
    const current = new URLSearchParams(window.location.search);
    const next = bookingListSearchWith(current, {
      branch: branchId,
      employee,
      channel,
      home,
      sort,
    }).toString();
    const address = `${window.location.pathname}${next === '' ? '' : `?${next}`}${window.location.hash}`;
    if (address !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      window.history.replaceState(window.history.state, '', address);
    }
  }, [branchId, employee, channel, home, sort]);

  const request: BookingListFilter = {
    ...(branchId === null ? {} : { branch_id: branchId }),
    ...(employee === null ? {} : { employee_id: employee }),
    ...(filter.status === undefined || filter.status.length === 0
      ? {}
      : { status: knownStatuses(filter.status) }),
    ...(channel.length === 0 ? {} : { channel: [...channel] }),
    ...(home ? { location_type: [LocationType.HOME] } : {}),
    ...(filter.from === undefined ? {} : { from: filter.from }),
    ...(filter.to === undefined ? {} : { to: filter.to }),
    ...(q === '' ? {} : { q }),
    sort,
  };
  const list = usePagedList<BookingListItem>({
    fetchPage: (page) => fetchBookingsPage(request, page),
    resetKey: JSON.stringify([request, attempt]),
  });

  const open = (row: BookingListItem) =>
    router.push(
      bookingDetailAddress(
        { pathname: window.location.pathname, search: window.location.search },
        row.id,
      ),
    );
  const create = () =>
    openBookingDrawer(router, {
      pathname: window.location.pathname,
      search: window.location.search,
    });

  const servicesOf = (row: BookingListItem) =>
    locale === 'en' ? (row.services_label_en ?? row.services_label_mm) : row.services_label_mm;
  const flags = (row: BookingListItem) => (
    <>
      {row.location_type === LocationType.HOME ? <FlagChip flag="home_service" /> : null}
      {row.channel === BookingChannel.ONLINE ? <FlagChip flag="online_booking" /> : null}
    </>
  );

  const columns: readonly DataTableColumn<BookingListItem>[] = [
    {
      key: 'date',
      header: t('column.date'),
      kind: 'date',
      value: (row) => row.business_date,
      sortKey: 'starts_at',
    },
    {
      key: 'time',
      header: t('column.time'),
      kind: 'custom',
      render: (row) => (
        <span className="font-numeric">
          {formatTimeRange(row.starts_at as Instant, row.ends_at as Instant, format)}
        </span>
      ),
      sortKey: 'starts_at',
    },
    {
      key: 'customer',
      header: t('column.customer'),
      kind: 'custom',
      render: (row) => (
        <span className="flex flex-wrap items-center gap-2" data-testid={`booking-row-${row.id}`}>
          <DataText>{row.customer_name}</DataText>
          {flags(row)}
        </span>
      ),
    },
    { key: 'services', header: t('column.services'), kind: 'text', value: servicesOf },
    {
      key: 'barber',
      header: t('column.barber'),
      kind: 'custom',
      render: (row) => <EmployeeChip name={row.booked_employee.display_name} />,
    },
    {
      key: 'channel',
      header: t('column.channel'),
      kind: 'text',
      value: (row) => t(`channel.${row.channel}`),
      // From 768 to 1023 px the Channel column is hidden until the Columns menu shows it (owner BL3).
      defaultVisible: desktop,
    },
    {
      key: 'status',
      header: t('column.status'),
      kind: 'status',
      value: (row) => ({ table: 'bookings', code: row.status }),
    },
    {
      key: 'total',
      header: t('column.total'),
      kind: 'money',
      value: (row) => moneyFromWire(row.total_amount),
    },
  ];
  const totals: Readonly<Record<string, Mmk>> = {
    total: sumMoney(list.items.map((row) => moneyFromWire(row.total_amount))),
  };

  const cardOf = (row: BookingListItem): { fields: CardFields } => ({
    fields: [
      <span key="time" className="font-numeric">
        {formatTime(row.starts_at as Instant, format)}
      </span>,
      <span key="customer" data-testid={`booking-row-${row.id}`}>
        <DataText>{row.customer_name}</DataText>
      </span>,
      <DataText key="services">{servicesOf(row)}</DataText>,
      <span key="status" className="flex flex-wrap items-center gap-2">
        <StatusBadge table="bookings" code={row.status} />
        {flags(row)}
      </span>,
    ],
  });

  let content: ReactNode;
  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    content = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => setAttempt((value) => value + 1)}
        />
      </MainQueryState>
    );
  } else if (!list.loading && list.items.length === 0) {
    content =
      q !== '' ? (
        <EmptyState title={t('emptySearch')} />
      ) : (
        <EmptyState
          title={t('empty')}
          action={{
            label: tNav('new'),
            allowed:
              branchId === null ? can('booking.create') : can('booking.create', { branchId }),
            onPress: create,
          }}
        />
      );
  } else {
    content = (
      <>
        {tablet ? (
          <DataTable
            columns={columns}
            rows={list.items}
            rowKey={(row) => row.id}
            card={cardOf}
            userId={me?.user.id ?? ''}
            storageKey="booking-list"
            totals={totals}
            loading={list.loading}
            sort={sort}
            onSortChange={(next) => isSort(next) && setSort(next)}
            onRowPress={open}
          />
        ) : list.loading ? (
          <CardList rows={[]} loading rowKey={(row: BookingListItem) => row.id} card={cardOf} />
        ) : (
          groupByDate(list.items).map(([date, rows]) => (
            <section
              key={date}
              className="grid gap-2"
              aria-label={date}
              data-testid={`booking-list-${date}`}
            >
              <h2 className="text-lg font-semibold">
                <DateText value={date} weekday />
              </h2>
              <CardList rows={rows} rowKey={(row) => row.id} card={cardOf} onRowPress={open} />
            </section>
          ))
        )}
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="booking-list">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        filterBar={
          <BookingListFilters
            value={filter}
            onChange={setFilter}
            barbers={barbers}
            employee={employee}
            onEmployee={(id) => setChosen({ id, branch: branchId })}
            channel={channel}
            onChannel={setChannel}
            home={home}
            onHome={setHome}
          />
        }
      />
      {content}
    </div>
  );
}

/** The page: without a `booking.*` code the forbidden page, and no request is made. */
export function BookingListScreen() {
  const can = useCan();
  if (!holdsAnyBooking(can)) return <RefusedPage code="forbidden" />;
  return <BookingList />;
}
