'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type AttendanceRecord,
  AttendanceMethod,
  ClockOutSource,
  ManualReason,
  formatDate,
  localized,
} from '@point/shared';
import { DataText, DateText, Drawer, ErrorState, FlagChip, Skeleton } from '@point/ui';

import { exceptionFlags } from '../../lib/attendance/exception-flags';
import { recordDrawerKey } from '../../lib/attendance/address';
import { useAttendanceRecord } from '../../lib/attendance/records-queries';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';

// The record drawer (add-attendance-records spec "The record drawer offers the actions the caller may take" ·
// AD-ATT-04 · AD-DET-03 · AD-LIST-03 / 04 · AD-RSN-02 · owner AR-S2 = A · design D10), at
// `?drawer=record:<id>`: the employee and branch, the date, the times and what they came to (late, early,
// worked), how the record was made, who entered, corrected or voided it and why. The actions the caller may
// take (*Clock out*, *Correct*, *Void*) and the lock banner follow with the next part.

export function RecordDrawer({
  id,
  onClose,
  fromAddress = false,
}: Readonly<{ id: string; onClose: () => void; fromAddress?: boolean }>) {
  const tNav = useTranslations('team.nav');
  const record = useAttendanceRecord(id);
  // The drawer closes first — its `?drawer=` entry leaves the history — and then the screen goes on.
  const [open, setOpen] = useState(true);
  useEffect(() => {
    if (!open) onClose();
  }, [open, onClose]);
  const finish = () => {
    if (fromAddress) {
      const params = new URLSearchParams(window.location.search);
      params.delete('drawer');
      const rest = params.toString();
      window.history.replaceState(
        window.history.state,
        '',
        `${window.location.pathname}${rest === '' ? '' : `?${rest}`}${window.location.hash}`,
      );
    }
    setOpen(false);
  };
  let body;
  if (record.data === undefined && record.isError) {
    const { code, request_id } = screenProblem(record.error);
    body = (
      <MainQueryState error={record.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => record.refetch()}
        />
      </MainQueryState>
    );
  } else if (record.data === undefined) {
    body = <Skeleton shape="text" count={4} />;
  } else {
    body = <RecordDetail record={record.data} />;
  }
  return (
    <Drawer
      open={open}
      onOpenChange={(next) => (next ? undefined : finish())}
      title={record.data?.employee.display_name ?? tNav('attendance')}
      urlKey={recordDrawerKey(id)}
    >
      <div className="grid gap-6" data-testid="record-drawer">
        {body}
      </div>
    </Drawer>
  );
}

function RecordDetail({ record }: Readonly<{ record: AttendanceRecord }>) {
  const t = useTranslations('attendance');
  const locale = useLocale() as Locale;
  const me = useMe().data;
  const branch = me?.branches_in_scope.find((item) => item.id === record.branch_id);
  const voided = record.voided_at !== null;
  // The position is for `attendance.update` holders only: the API leaves it out for everyone else.
  const position =
    record.clock_in_latitude == null || record.clock_in_longitude == null
      ? null
      : [record.clock_in_latitude, record.clock_in_longitude].join(', ');

  return (
    <section className="grid gap-2" data-testid="record-summary">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">
          <DataText>{record.employee.display_name}</DataText>
        </span>
        {record.method === AttendanceMethod.MANUAL ? <FlagChip flag="manual_attendance" /> : null}
        {voided ? <span className="text-sm font-semibold">{t('my.voided')}</span> : null}
        {exceptionFlags(record.exceptions).map(({ id, flag }) => (
          <FlagChip key={id} flag={flag} />
        ))}
      </div>
      {branch === undefined ? null : (
        <Detail label={t('field.branch')}>
          <DataText>{localized(branch, 'name', locale)}</DataText>
        </Detail>
      )}
      <Detail label={t('field.date')}>{formatDate(record.business_date, { locale })}</Detail>
      <Detail label={t('field.clockIn')} testId="record-clock-in">
        <DateText value={record.clock_in_at} mode="datetime" />
      </Detail>
      <Detail label={t('field.clockOut')} testId="record-clock-out">
        {record.clock_out_at === null ? (
          t('my.open')
        ) : (
          <DateText value={record.clock_out_at} mode="datetime" />
        )}
      </Detail>
      {record.late_minutes > 0 ? (
        <Detail label={t('field.late')}>
          {t('field.minutes', { count: record.late_minutes })}
        </Detail>
      ) : null}
      {record.early_leave_minutes > 0 ? (
        <Detail label={t('field.earlyLeave')}>
          {t('field.minutes', { count: record.early_leave_minutes })}
        </Detail>
      ) : null}
      {record.worked_minutes === null ? null : (
        <Detail label={t('field.worked')}>
          {t('field.minutes', { count: record.worked_minutes })}
        </Detail>
      )}
      {record.clock_in_distance_meters === null ? null : (
        <Detail label={t('field.distance')}>
          {t('my.distance', { meters: record.clock_in_distance_meters })}
        </Detail>
      )}
      {position === null ? null : (
        <Detail label={t('my.position')} testId="record-position">
          {position}
        </Detail>
      )}
      {record.manual_reason === null ? null : (
        <Detail label={t('field.reason')} testId="record-manual-reason">
          {record.manual_reason === ManualReason.OTHER
            ? t('form.reason.other')
            : t('form.reason.phone')}
          {record.manual_note === null ? null : (
            <>
              {' · '}
              <DataText>{record.manual_note}</DataText>
            </>
          )}
        </Detail>
      )}
      {record.entered_by === null ? null : (
        <Detail label={t('field.enteredBy')}>
          <DataText>{record.entered_by.display_name}</DataText>
        </Detail>
      )}
      {record.corrected_at === null ? null : (
        <Detail
          label={
            record.clock_out_source === ClockOutSource.MANUAL
              ? t('field.closedBy')
              : t('field.correctedBy')
          }
          testId="record-correction"
        >
          <DataText>{record.corrected_by?.display_name ?? ''}</DataText>
          {record.correction_reason === null ? null : (
            <>
              {' · '}
              <DataText>{record.correction_reason}</DataText>
            </>
          )}
        </Detail>
      )}
      {record.voided_at === null ? null : (
        <Detail label={t('field.voidedBy')} testId="record-void">
          <DataText>{record.voided_by?.display_name ?? ''}</DataText>
          {record.void_reason === null ? null : (
            <>
              {' · '}
              <DataText>{record.void_reason}</DataText>
            </>
          )}
        </Detail>
      )}
    </section>
  );
}

function Detail({
  label,
  children,
  testId,
}: Readonly<{ label: string; children: React.ReactNode; testId?: string }>) {
  return (
    <p
      className="grid gap-0.5 text-sm"
      {...(testId === undefined ? {} : { 'data-testid': testId })}
    >
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </p>
  );
}
