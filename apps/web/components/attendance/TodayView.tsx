'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type TodayAttendanceItem, formatTime, formatTimeRange } from '@point/shared';
import { Button, DataText, EmptyState, ErrorState, FlagChip, Skeleton } from '@point/ui';

import { exceptionFlags } from '../../lib/attendance/exception-flags';
import { useAttendanceToday } from '../../lib/attendance/records-queries';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { TodayStateBadge } from './TodayStateBadge';

// *Today* of Team › Attendance (add-attendance-records spec "\"Who is in\" today" · AD-ATT-03 · AD-STATE-01 …
// 04 · design D10): one card per employee with a shift or a record at the branch today — name, state badge,
// the day's blocks and the latest record's times; the open exceptions show as the late / absent flags. The
// card opens the employee's record in the Records drawer when there is one. A failed first load shows the
// error state with Retry, a refused one the 403 / 404 page.

export function TodayView({
  branchId,
  onOpenRecord,
}: Readonly<{ branchId: string | null; onOpenRecord: (id: string) => void }>) {
  const t = useTranslations('attendance');
  const locale = useLocale() as Locale;
  const today = useAttendanceToday(branchId);
  if (branchId === null) return <EmptyState title={t('today.chooseBranch')} />;
  if (today.data === undefined && today.isError) {
    const { code, request_id } = screenProblem(today.error);
    return (
      <MainQueryState error={today.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => today.refetch()}
        />
      </MainQueryState>
    );
  }
  if (today.data === undefined) return <Skeleton shape="card" count={3} />;
  if (today.data.items.length === 0) return <EmptyState title={t('today.empty')} />;

  const fieldsOf = (item: TodayAttendanceItem) => {
    const blocks = item.blocks
      .map((block) => formatTimeRange(block.starts_at, block.ends_at, { locale }))
      .join(' · ');
    const record = item.record;
    const flags = exceptionFlags(item.open_exceptions);
    const times =
      record === null
        ? null
        : [
            formatTime(record.clock_in_at, { locale }),
            record.clock_out_at === null || record.clock_out_at === undefined
              ? null
              : formatTime(record.clock_out_at, { locale }),
          ]
            .filter((part) => part !== null)
            .join(' – ');
    return [
      <span key="name" data-testid={`today-row-${item.employee.id}`}>
        <DataText>{item.employee.display_name}</DataText>
      </span>,
      <TodayStateBadge key="state" state={item.state} />,
      ...(blocks === '' ? [] : [<span key="blocks">{blocks}</span>]),
      ...(times === null ? [] : [<span key="times">{times}</span>]),
      ...(flags.length === 0
        ? []
        : [
            <span key="flags" className="flex flex-wrap gap-1">
              {flags.map(({ id, flag }) => (
                <FlagChip key={id} flag={flag} />
              ))}
            </span>,
          ]),
      ...(record === null
        ? []
        : [
            <Button
              key="open"
              variant="ghost"
              className="font-semibold text-primary underline"
              data-testid={`today-open-${item.employee.id}`}
              onClick={() => onOpenRecord(record.id)}
            >
              {t('today.openRecord')}
            </Button>,
          ]),
    ];
  };

  return (
    <ul className="grid gap-2 md:grid-cols-2" data-testid="today-list">
      {today.data.items.map((item) => (
        <li key={item.employee.id} className="rounded-md border border-border bg-card p-3">
          <div className="flex min-w-0 flex-col gap-1">
            {fieldsOf(item).map((field, index) => (
              <div key={index} className={index === 0 ? 'font-semibold' : 'text-sm'}>
                {field}
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}
