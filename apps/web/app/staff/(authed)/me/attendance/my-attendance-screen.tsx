'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type AttendanceException,
  type AttendanceRecord,
  type BusinessDate,
  AttendanceExceptionType,
  AttendanceMethod,
  formatDate,
  monthBounds,
  plusDays,
  todayMmt,
} from '@point/shared';
import {
  Button,
  CardList,
  DataText,
  EmptyState,
  ErrorState,
  FlagChip,
  PageHeader,
  Sheet,
  Skeleton,
  StatusBadge,
  useNow,
  type CardSpec,
} from '@point/ui';

import { useAttendanceRealtime } from '../../../../../lib/attendance/attendance-map';
import { useClockMessages } from '../../../../../lib/attendance/clock-messages';
import { useMyAttendance } from '../../../../../lib/attendance/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState } from '../../../../../lib/session/main-query-state';

// /me/attendance — Me › My attendance (add-attendance-clock spec "My attendance lists own records and
// exceptions" · P5.ATT.04 · AD-LIST-01 · AD-STATE-01 … 03 · P5-RULE-13 privacy): the caller's records of the
// chosen month, this month first — date, branch, in and out times, the manual badge, the distance and the
// flags late / early / voided — and the month's exceptions with type, minutes and status. The list shows the
// distance only; the record sheet shows the coordinates as text. Times are the server's.

/** Between the first and the last time of a record. */
const TO = ' – ';
/** Between two facts of one row. */
const SEP = ' · ';

export function MyAttendanceScreen() {
  const t = useTranslations('attendance.my');
  const locale = useLocale() as Locale;
  const today = todayMmt(useNow());
  const [month, setMonth] = useState(() => monthBounds(today).first);
  const bounds = monthBounds(month);
  const current = bounds.first === monthBounds(today).first;
  const attendance = useMyAttendance(bounds.first, current ? today : bounds.last);
  useAttendanceRealtime();
  const messages = useClockMessages();
  const [sheet, setSheet] = useState<AttendanceRecord | null>(null);
  const tCommon = useTranslations('common.action');

  let body;
  if (attendance.data === undefined && attendance.isError) {
    const { code, request_id } = screenProblem(attendance.error);
    body = (
      <MainQueryState error={attendance.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => attendance.refetch()}
        />
      </MainQueryState>
    );
  } else if (attendance.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else if (attendance.data.items.length === 0 && attendance.data.exceptions.length === 0) {
    body = <EmptyState title={t('empty')} />;
  } else {
    const { items, exceptions } = attendance.data;
    body = (
      <>
        <div data-testid="my-attendance-list">
          <CardList
            rows={items}
            rowKey={(record) => record.id}
            onRowPress={setSheet}
            card={(record) => recordCard(record, messages, locale, t)}
          />
        </div>
        {exceptions.length === 0 ? null : (
          <section className="grid gap-2">
            <h2 className="text-lg font-semibold">{t('exceptions')}</h2>
            <div data-testid="my-attendance-exceptions">
              <CardList
                rows={exceptions}
                rowKey={(exception) => exception.id}
                card={(exception) => ({
                  fields: [
                    <span key="date" data-testid={`my-exception-${exception.id}`}>
                      {formatDate(exception.business_date, { locale })}
                    </span>,
                    <ExceptionLabel key="type" exception={exception} />,
                    <StatusBadge
                      key="status"
                      table="attendance_exceptions"
                      code={exception.status}
                    />,
                  ],
                })}
              />
            </div>
          </section>
        )}
      </>
    );
  }

  return (
    <div className="grid w-full max-w-3xl gap-6" data-testid="my-attendance">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      <div className="flex items-center gap-2" data-testid="my-attendance-month">
        <Button
          iconOnly
          icon={<ChevronLeft aria-hidden />}
          aria-label={tCommon('previous')}
          onClick={() => setMonth(monthBounds(plusDays(bounds.first, -1)).first)}
          data-testid="my-attendance-prev"
        />
        <p className="min-w-28 text-center font-semibold" data-testid="my-attendance-month-label">
          {monthLabel(bounds.first, locale)}
        </p>
        <Button
          iconOnly
          icon={<ChevronRight aria-hidden />}
          aria-label={tCommon('next')}
          disabled={current}
          onClick={() => setMonth(monthBounds(plusDays(bounds.last, 1)).first)}
          data-testid="my-attendance-next"
        />
      </div>
      {body}
      {sheet === null ? null : (
        <RecordSheet record={sheet} messages={messages} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

/** `Oct/2026` — the month of a business date in the shared date format (AD-FMT-02). */
function monthLabel(first: BusinessDate, locale: Locale): string {
  return formatDate(first, { locale }).slice('01/'.length);
}

type Messages = ReturnType<typeof useClockMessages>;
type Translate = ReturnType<typeof useTranslations<'attendance.my'>>;

/** The card of one record: date and branch, the times and the distance, the flags (AD-LIST-02). */
function recordCard(
  record: AttendanceRecord,
  messages: Messages,
  locale: Locale,
  t: Translate,
): CardSpec {
  const flags = [
    ...(record.late_minutes > 0
      ? [messages.warningTexts([{ code: 'late', params: { minutes: record.late_minutes } }])]
      : []),
    ...(record.early_leave_minutes > 0
      ? [
          messages.warningTexts([
            { code: 'early_leave', params: { minutes: record.early_leave_minutes } },
          ]),
        ]
      : []),
  ].flat();
  return {
    fields: [
      <span key="title" data-testid={`my-record-${record.id}`}>
        {formatDate(record.business_date, { locale, weekday: true })}
        {SEP}
        <DataText>{messages.branchName(record.branch_id)}</DataText>
      </span>,
      <span key="times" className={record.voided_at === null ? '' : 'line-through'}>
        {messages.time(record.clock_in_at)}
        {TO}
        {record.clock_out_at === null ? t('open') : messages.time(record.clock_out_at)}
        {record.clock_in_distance_meters === null
          ? ''
          : `${SEP}${t('distance', { meters: record.clock_in_distance_meters })}`}
      </span>,
      <span key="flags" className="flex flex-wrap gap-2">
        {record.method === AttendanceMethod.MANUAL ? <FlagChip flag="manual_attendance" /> : null}
        {flags.map((text) => (
          <span key={text}>{text}</span>
        ))}
        {record.voided_at === null ? null : <span className="font-semibold">{t('voided')}</span>}
      </span>,
    ],
  };
}

function ExceptionLabel({ exception }: Readonly<{ exception: AttendanceException }>) {
  const t = useTranslations('attendance');
  const tFlag = useTranslations('status.flag');
  const minutes = exception.minutes ?? 0;
  switch (exception.exception_type) {
    case AttendanceExceptionType.LATE:
      return <span>{t('warning.late', { minutes })}</span>;
    case AttendanceExceptionType.EARLY_LEAVE:
      return <span>{t('warning.early_leave', { minutes })}</span>;
    case AttendanceExceptionType.ABSENT:
      return <span>{tFlag('attendance_absent')}</span>;
    default:
      return <span>{t('my.incomplete')}</span>;
  }
}

/** The record as the employee may read it: both times, the distances and — as text — the coordinates. */
function RecordSheet({
  record,
  messages,
  onClose,
}: Readonly<{
  record: AttendanceRecord;
  messages: ReturnType<typeof useClockMessages>;
  onClose: () => void;
}>) {
  const t = useTranslations('attendance');
  const locale = useLocale() as Locale;
  const place = (latitude: number | null | undefined, longitude: number | null | undefined) =>
    latitude == null || longitude == null ? null : `${latitude}, ${longitude}`;
  const inPlace = place(record.clock_in_latitude, record.clock_in_longitude);
  const outPlace = place(record.clock_out_latitude, record.clock_out_longitude);
  const inText = `${t('my.position')}: ${inPlace ?? ''}`;
  const outText = `${t('my.position')}: ${outPlace ?? ''}`;
  return (
    <Sheet
      open
      side="bottom"
      onOpenChange={onClose}
      title={`${formatDate(record.business_date, { locale })}${SEP}${messages.branchName(record.branch_id)}`}
    >
      <dl className="grid gap-3" data-testid="my-record-sheet">
        <div>
          <dt className="font-semibold">{t('clock.clockIn')}</dt>
          <dd>
            {messages.time(record.clock_in_at)}
            {record.clock_in_distance_meters === null
              ? ''
              : `${SEP}${t('my.distance', { meters: record.clock_in_distance_meters })}`}
          </dd>
          {inPlace === null ? null : (
            <dd className="text-sm text-muted-foreground" data-testid="my-record-in-position">
              {inText}
            </dd>
          )}
        </div>
        <div>
          <dt className="font-semibold">{t('clock.clockOut')}</dt>
          <dd>
            {record.clock_out_at === null ? t('my.open') : messages.time(record.clock_out_at)}
            {record.clock_out_distance_meters === null
              ? ''
              : `${SEP}${t('my.distance', { meters: record.clock_out_distance_meters })}`}
          </dd>
          {outPlace === null ? null : (
            <dd className="text-sm text-muted-foreground" data-testid="my-record-out-position">
              {outText}
            </dd>
          )}
        </div>
      </dl>
    </Sheet>
  );
}
