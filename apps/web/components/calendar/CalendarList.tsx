'use client';

import { Globe, House } from 'lucide-react';
import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { BookingChannel, BookingStatus, LocationType, formatTime } from '@point/shared';
import { DataTable, type DataTableColumn, DataText, StatusBadge } from '@point/ui';

import type { WholeItem } from '../../lib/calendar/day-model';
import { useHighlighted } from '../../lib/calendar/use-highlight';

// The List view (add-booking-calendar-views design D5 · AD-CAL-06 · AD-CAL-07 · AD-CMP-07 · AD-LIST-02): the
// non-redacted bookings of the view in time order — start – end time, customer, services label of the language,
// the barber, the branch (the Barber view only), the status badge and the home / online flags. A table from
// 768 px, cards below (DataTable does both); a row opens the booking detail only where the caller may read it.
// A cancelled booking is muted with its time struck through (AD-CMP-05).

const STORAGE_KEY = 'calendar-list';

export function CalendarList({
  rows,
  locale,
  userId,
  barberView,
  employeeName,
  branchName,
  canOpen,
  onOpen,
}: Readonly<{
  rows: readonly WholeItem[];
  locale: Locale;
  userId: string;
  /** The Barber view lists every branch's bookings, so the branch name is a column. */
  barberView: boolean;
  employeeName: (employeeId: string) => string;
  branchName: (branchId: string) => string;
  canOpen: (row: WholeItem) => boolean;
  onOpen: (row: WholeItem) => void;
}>) {
  const t = useTranslations('calendar.list.column');
  const tFlag = useTranslations('status.flag');

  const timeOf = (row: WholeItem): string =>
    `${formatTime(row.starts_at, { locale })} – ${formatTime(row.ends_at, { locale })}`;
  const timeCell = (row: WholeItem) => <TimeCell row={row} text={timeOf(row)} />;
  const services = (row: WholeItem): string =>
    (locale === 'en' ? row.services_label_en : row.services_label_mm) ?? '';
  const flags = (row: WholeItem) => (
    <span className="inline-flex items-center gap-1">
      {row.location_type === LocationType.HOME ? (
        <span role="img" aria-label={tFlag('home_service')}>
          <House aria-hidden className="size-4" />
        </span>
      ) : null}
      {row.channel === BookingChannel.ONLINE ? (
        <span role="img" aria-label={tFlag('online_booking')}>
          <Globe aria-hidden className="size-4" />
        </span>
      ) : null}
    </span>
  );

  const columns: readonly DataTableColumn<WholeItem>[] = [
    { key: 'time', header: t('time'), kind: 'custom', render: timeCell },
    {
      key: 'customer',
      header: t('customer'),
      kind: 'custom',
      render: (row) => <DataText>{row.customer_name}</DataText>,
    },
    { key: 'services', header: t('services'), kind: 'text', value: services },
    {
      key: 'barber',
      header: t('barber'),
      kind: 'custom',
      render: (row) => <DataText>{employeeName(row.booked_employee_id)}</DataText>,
    },
    ...(barberView
      ? [
          {
            key: 'branch',
            header: t('branch'),
            kind: 'custom',
            render: (row: WholeItem) => <DataText>{branchName(row.branch_id)}</DataText>,
          } satisfies DataTableColumn<WholeItem>,
        ]
      : []),
    {
      key: 'status',
      header: t('status'),
      kind: 'status',
      value: (row) => ({ table: 'bookings', code: row.status }),
    },
    { key: 'flags', kind: 'custom', render: flags },
  ];

  return (
    <div data-testid="calendar-list">
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(row) => row.id}
        userId={userId}
        storageKey={STORAGE_KEY}
        card={(row) => ({
          fields: [
            <span key="title" className="font-semibold" data-testid="list-card">
              {timeCell(row)} · <DataText>{row.customer_name}</DataText>
            </span>,
            <DataText key="services">{services(row)}</DataText>,
            <span key="who">
              <DataText>{employeeName(row.booked_employee_id)}</DataText>
              {barberView ? (
                <>
                  {' · '}
                  <DataText>{branchName(row.branch_id)}</DataText>
                </>
              ) : null}
            </span>,
            <span key="state" className="inline-flex items-center gap-2">
              <StatusBadge table="bookings" code={row.status} />
              {flags(row)}
            </span>,
          ],
        })}
        onRowPress={(row) => {
          if (canOpen(row)) onOpen(row);
        }}
      />
    </div>
  );
}

/** The time of a row: struck through when cancelled, `bg-accent` for 2,000 ms after another person's change (AD-RT-02). */
function TimeCell({ row, text }: Readonly<{ row: WholeItem; text: string }>) {
  const highlighted = useHighlighted(row.id);
  const classes = [
    row.status === BookingStatus.CANCELLED ? 'line-through' : '',
    highlighted ? 'bg-accent' : '',
    'transition-colors duration-150 motion-reduce:transition-none',
  ]
    .filter((name) => name !== '')
    .join(' ');
  return (
    <span data-testid="list-time" className={classes}>
      {text}
    </span>
  );
}
