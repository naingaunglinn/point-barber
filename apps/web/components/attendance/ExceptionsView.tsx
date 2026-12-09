'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  AttendanceExceptionStatus,
  AttendanceExceptionType,
  type AttendanceException,
  type Problem,
  formatDate,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  DataTable,
  type DataTableColumn,
  DataText,
  EmptyState,
  ErrorState,
  FormAlert,
  Pagination,
  ReasonDialog,
  Skeleton,
  StatusBadge,
  toast,
  useNow,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  useAttendanceExceptions,
  useAttendanceSummary,
  useResolveException,
} from '../../lib/attendance/exceptions-queries';
import { useRecordsAccess } from '../../lib/attendance/records-access';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';
import { ExceptionLeaveDialog } from './ExceptionLeaveDialog';

// *Exceptions* of Team › Attendance (add-attendance-records spec "The exceptions board resolves in place" ·
// AD-ATT-03 · owner C8 / C9 / C11 · AD-LIST-01 / 02 / 06 · AD-STATE-01 … 04 · design D10): the tabs *Today* and
// *This month*, the month's counts per employee (P5.ATR.08), the OPEN list by default with the hint that OPEN
// and CONFIRMED are deducted in payroll, and on each OPEN row **Excused** (reason), **Confirmed**, **Leave**
// (a covering leave or a new one) and **Void** (reason); **Undo** on a resolved row. A row flagged
// `changed_after_resolution` shows the flag; a `locked` row and the caller's own row have no action.

type Tab = 'today' | 'month';
const TYPE_KEY: Readonly<Record<number, string>> = {
  [AttendanceExceptionType.LATE]: 'late',
  [AttendanceExceptionType.EARLY_LEAVE]: 'early_leave',
  [AttendanceExceptionType.ABSENT]: 'absent',
  [AttendanceExceptionType.INCOMPLETE]: 'incomplete',
};
const STATUS_CODES = [
  AttendanceExceptionStatus.OPEN,
  AttendanceExceptionStatus.EXCUSED,
  AttendanceExceptionStatus.CONFIRMED,
  AttendanceExceptionStatus.LEAVE,
  AttendanceExceptionStatus.VOID,
];

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

type Pending = {
  readonly kind: 'excused' | 'void' | 'leave';
  readonly exception: AttendanceException;
} | null;

export function ExceptionsView({ branchId }: Readonly<{ branchId: string | null }>) {
  const t = useTranslations('attendance');
  const locale = useLocale() as Locale;
  const today = todayMmt(useNow());
  const me = useMe().data;
  const access = useRecordsAccess();
  const [tab, setTab] = useState<Tab>('today');
  const [status, setStatus] = useState<number[]>([AttendanceExceptionStatus.OPEN]);
  const [pending, setPending] = useState<Pending>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const month = today.slice(0, 7);
  const list = useAttendanceExceptions({
    branchId,
    from: tab === 'today' ? today : `${month}-01`,
    to: today,
    status,
  });
  const summary = useAttendanceSummary(branchId, month);

  const typeName = (exception: AttendanceException) =>
    t(`exceptions.type.${TYPE_KEY[exception.exception_type] ?? 'incomplete'}`);
  const minutes = (exception: AttendanceException) =>
    exception.minutes === null ? '' : t('field.minutes', { count: exception.minutes });

  const columns: readonly DataTableColumn<AttendanceException>[] = [
    {
      key: 'employee',
      header: t('field.employee'),
      kind: 'custom',
      render: (row) => (
        <span data-testid={`exception-row-${row.id}`}>
          <DataText>{row.employee.display_name}</DataText>
        </span>
      ),
    },
    {
      key: 'date',
      header: t('field.date'),
      kind: 'text',
      value: (row) => formatDate(row.business_date, { locale }),
    },
    {
      key: 'type',
      header: t('exceptions.typeHeader'),
      kind: 'text',
      value: (row) => [typeName(row), minutes(row)].filter((part) => part !== '').join(' · '),
    },
    {
      key: 'status',
      header: t('exceptions.statusHeader'),
      kind: 'custom',
      render: (row) => <Status exception={row} />,
    },
    { key: 'actions', header: '', kind: 'custom', render: (row) => actions(row) },
  ];

  function actions(row: AttendanceException) {
    if (!access.mayResolve(row)) return null;
    return <RowActions exception={row} onPending={setPending} onRefused={setAlert} />;
  }

  let body;
  if (list.items.length === 0 && list.error !== null) {
    const { code, request_id } = screenProblem(list.error);
    body = (
      <MainQueryState error={list.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={list.retry}
        />
      </MainQueryState>
    );
  } else if (!list.loading && list.items.length === 0) {
    body = <EmptyState title={t('exceptions.empty')} />;
  } else {
    body = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(row) => row.id}
          card={(row) => ({
            fields: [
              <span key="who" data-testid={`exception-row-${row.id}`}>
                <DataText>{row.employee.display_name}</DataText>
              </span>,
              <span key="what">
                {formatDate(row.business_date, { locale })} · {typeName(row)} {minutes(row)}
              </span>,
              <Status key="status" exception={row} />,
              <span key="actions">{actions(row)}</span>,
            ],
          })}
          userId={me?.user.id ?? ''}
          storageKey="team-attendance-exceptions"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid gap-4" data-testid="exceptions-view">
      <ChoiceGroup
        aria-label={t('nav.exceptions')}
        data-testid="exceptions-tabs"
        options={[
          { value: 'today', label: t('exceptions.tabToday'), testId: 'exceptions-tab-today' },
          { value: 'month', label: t('exceptions.tabMonth'), testId: 'exceptions-tab-month' },
        ]}
        value={tab}
        onChange={(next) => setTab(next === 'month' ? 'month' : 'today')}
      />
      <ChoiceGroup
        label={t('exceptions.statusHeader')}
        data-testid="exceptions-status"
        options={STATUS_CODES.map((code) => ({
          value: String(code),
          label: statusLabel(t, code),
          testId: `exceptions-status-${code}`,
        }))}
        value={String(status[0] ?? AttendanceExceptionStatus.OPEN)}
        onChange={(next) => setStatus([Number(next)])}
      />
      <Counts summary={summary} />
      <p className="text-sm text-muted-foreground" data-testid="exceptions-hint">
        {t('exceptions.deductHint')}
      </p>
      {alert === null ? null : <FormAlert problem={alert} data-testid="exceptions-alert" />}
      {body}
      {pending?.kind === 'leave' ? (
        <ExceptionLeaveDialog exception={pending.exception} onClose={() => setPending(null)} />
      ) : null}
      {pending?.kind === 'excused' || pending?.kind === 'void' ? (
        <ResolveReasonDialog
          kind={pending.kind}
          exception={pending.exception}
          onClose={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}

function statusLabel(t: ReturnType<typeof useTranslations>, code: number): string {
  switch (code) {
    case AttendanceExceptionStatus.EXCUSED:
      return t('exceptions.excused');
    case AttendanceExceptionStatus.CONFIRMED:
      return t('exceptions.confirmed');
    case AttendanceExceptionStatus.LEAVE:
      return t('exceptions.leave');
    case AttendanceExceptionStatus.VOID:
      return t('exceptions.void');
    default:
      return t('exceptions.open');
  }
}

function Status({ exception }: Readonly<{ exception: AttendanceException }>) {
  const t = useTranslations('attendance.exceptions');
  return (
    <span className="flex flex-wrap items-center gap-1">
      <StatusBadge table="attendance_exceptions" code={exception.status} />
      {exception.changed_after_resolution ? (
        <span className="text-xs font-semibold" data-testid={`exception-changed-${exception.id}`}>
          {t('changed')}
        </span>
      ) : null}
      {exception.locked ? (
        <span className="text-xs font-semibold" data-testid={`exception-locked-${exception.id}`}>
          {t('locked')}
        </span>
      ) : null}
    </span>
  );
}

function Counts({ summary }: Readonly<{ summary: ReturnType<typeof useAttendanceSummary> }>) {
  const t = useTranslations('attendance.exceptions.counts');
  if (summary.data === undefined) {
    return summary.isError ? null : <Skeleton shape="text" count={2} />;
  }
  if (summary.data.items.length === 0) return null;
  return (
    <ul className="grid gap-1 text-sm md:grid-cols-2" data-testid="exceptions-counts">
      {summary.data.items.map((item) => (
        <li key={item.employee.id} className="rounded-md border border-border p-2">
          <span className="font-semibold">
            <DataText>{item.employee.display_name}</DataText>
          </span>
          {' · '}
          {t('line', {
            late: item.late_count,
            early: item.early_leave_count,
            absent: item.absent_days,
            open: item.exceptions_by_status.open,
          })}
        </li>
      ))}
    </ul>
  );
}

/** The buttons of one row: an OPEN exception can be resolved four ways, a resolved one undone. */
function RowActions({
  exception,
  onPending,
  onRefused,
}: Readonly<{
  exception: AttendanceException;
  onPending: (pending: Pending) => void;
  onRefused: (refusal: Refusal | null) => void;
}>) {
  const t = useTranslations('attendance.exceptions');
  const resolve = useResolveException(exception.id);
  const send = async (
    status: (typeof AttendanceExceptionStatus)[keyof typeof AttendanceExceptionStatus],
  ) => {
    onRefused(null);
    try {
      await resolve.mutateAsync({ status });
      toast.success(t('resolved'));
    } catch (error) {
      onRefused(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };
  if (exception.status !== AttendanceExceptionStatus.OPEN) {
    return (
      <Button
        loading={resolve.isPending}
        onClick={() => void send(AttendanceExceptionStatus.OPEN)}
        data-testid={`exception-undo-${exception.id}`}
      >
        {t('undo')}
      </Button>
    );
  }
  return (
    <span className="flex flex-wrap gap-2">
      <Button
        onClick={() => onPending({ kind: 'excused', exception })}
        data-testid={`exception-excused-${exception.id}`}
      >
        {t('excused')}
      </Button>
      <Button
        loading={resolve.isPending}
        onClick={() => void send(AttendanceExceptionStatus.CONFIRMED)}
        data-testid={`exception-confirmed-${exception.id}`}
      >
        {t('confirmed')}
      </Button>
      <Button
        onClick={() => onPending({ kind: 'leave', exception })}
        data-testid={`exception-leave-${exception.id}`}
      >
        {t('leave')}
      </Button>
      <Button
        variant="destructive"
        onClick={() => onPending({ kind: 'void', exception })}
        data-testid={`exception-void-${exception.id}`}
      >
        {t('void')}
      </Button>
    </span>
  );
}

/** Excused and Void both need a reason (AD-RSN-02): the shared dialog keeps open until one is typed. */
function ResolveReasonDialog({
  kind,
  exception,
  onClose,
}: Readonly<{ kind: 'excused' | 'void'; exception: AttendanceException; onClose: () => void }>) {
  const t = useTranslations('attendance.exceptions');
  const resolve = useResolveException(exception.id);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const label = kind === 'excused' ? t('excused') : t('void');
  return (
    <ReasonDialog
      open
      destructive={kind === 'void'}
      title={label}
      consequence={t(kind === 'excused' ? 'excusedConsequence' : 'voidConsequence', {
        name: exception.employee.display_name,
      })}
      source={{ type: 'free' }}
      note="required"
      noteLabel={t('reason')}
      confirmLabel={label}
      alert={
        alert === null ? undefined : (
          <FormAlert problem={alert} data-testid="exception-dialog-alert" />
        )
      }
      onCancel={onClose}
      onConfirm={async ({ note }) => {
        setAlert(null);
        try {
          await resolve.mutateAsync({
            status:
              kind === 'excused'
                ? AttendanceExceptionStatus.EXCUSED
                : AttendanceExceptionStatus.VOID,
            reason: note ?? '',
          });
          toast.success(t('resolved'));
          onClose();
        } catch (error) {
          setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
        }
        return undefined;
      }}
    />
  );
}
