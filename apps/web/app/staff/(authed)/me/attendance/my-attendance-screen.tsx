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
  DataText,
  EmptyState,
  ErrorState,
  FlagChip,
  PageHeader,
  Sheet,
  Skeleton,
  StatusBadge,
  useNow,
} from '@point/ui';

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
        <ul className="grid gap-2" data-testid="my-attendance-list">
          {items.map((record) => (
            <li key={record.id}>
              <RecordRow record={record} messages={messages} onOpen={() => setSheet(record)} />
            </li>
          ))}
        </ul>
        {exceptions.length === 0 ? null : (
          <section className="grid gap-2">
            <h2 className="text-lg font-semibold">{t('exceptions')}</h2>
            <ul className="grid gap-2" data-testid="my-attendance-exceptions">
              {exceptions.map((exception) => (
                <li
                  key={exception.id}
                  className="flex flex-wrap items-center gap-2 rounded-md border border-border p-3"
                  data-testid={`my-exception-${exception.id}`}
                >
                  <span className="font-semibold">{formatDate(exception.business_date, { locale })}</span>
                  <ExceptionLabel exception={exception} />
                  <StatusBadge table="attendance_exceptions" code={exception.status} />
                </li>
              ))}
            </ul>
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

function RecordRow({
  record,
  messages,
  onOpen,
}: Readonly<{
  record: AttendanceRecord;
  messages: ReturnType<typeof useClockMessages>;
  onOpen: () => void;
}>) {
  const t = useTranslations('attendance');
  const locale = useLocale() as Locale;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="grid min-h-12 w-full gap-1 rounded-md border border-border p-3 text-start hover:bg-muted"
      data-testid={`my-record-${record.id}`}
    >
      <span className="font-semibold">
        {formatDate(record.business_date, { locale, weekday: true })}
        {SEP}
        <DataText>{messages.branchName(record.branch_id)}</DataText>
      </span>
      <span className={record.voided_at === null ? '' : 'line-through'}>
        {messages.time(record.clock_in_at)}
        {TO}
        {record.clock_out_at === null ? t('my.open') : messages.time(record.clock_out_at)}
        {record.clock_in_distance_meters === null
          ? ''
          : `${SEP}${t('my.distance', { meters: record.clock_in_distance_meters })}`}
      </span>
      <span className="flex flex-wrap gap-2 text-sm">
        {record.method === AttendanceMethod.MANUAL ? <FlagChip flag="manual_attendance" /> : null}
        {record.late_minutes > 0 ? (
          <span>{t('warning.late', { minutes: record.late_minutes })}</span>
        ) : null}
        {record.early_leave_minutes > 0 ? (
          <span>{t('warning.early_leave', { minutes: record.early_leave_minutes })}</span>
        ) : null}
        {record.voided_at === null ? null : (
          <span className="font-semibold">{t('my.voided')}</span>
        )}
      </span>
    </button>
  );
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
              {t('my.position')}: {inPlace}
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
              {t('my.position')}: {outPlace}
            </dd>
          )}
        </div>
      </dl>
    </Sheet>
  );
}
