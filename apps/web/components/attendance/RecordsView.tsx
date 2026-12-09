'use client';

import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type AttendanceRecordListItem,
  AttendanceMethod,
  formatDate,
  formatTime,
  todayMmt,
} from '@point/shared';
import {
  ChoiceGroup,
  type DataTableColumn,
  Button,
  DataTable,
  DataText,
  EmptyState,
  ErrorState,
  FilterBar,
  type FilterValue,
  FlagChip,
  Pagination,
  Switch,
  filterFromSearch,
  useNow,
} from '@point/ui';

import {
  type RecordsFilter,
  useAttendanceRecords,
  useAttendanceEmployees,
} from '../../lib/attendance/records-queries';
import { screenProblem } from '../../lib/pos/problem';
import { MainQueryState } from '../../lib/session/main-query-state';
import { useMe } from '../../lib/session/use-me';

// *Records* of Team › Attendance (add-attendance-records spec "The records list shows distances only, within the
// caller's branches" · AD-ATT-04 · AD-LIST-01 / 02 / 05 / 06 · AD-STATE-01 … 04 · design D10): a table from
// 768 px, cards below, 25 a page. The filters — a date range (today when none), the employee, the method,
// *Not clocked out* and *Show voided* — and the branch of the context chip go to P5.ATR.01 as they stand; they
// and the drawer are kept in the address. The list has no coordinate at all (CG-SEC-07): only the distance.

const ALL_EMPLOYEES = 'all';
const ANY_METHOD = 'any';

export function RecordsView({
  branchId,
  onOpenRecord,
}: Readonly<{ branchId: string | null; onOpenRecord: (id: string) => void }>) {
  const t = useTranslations('attendance');
  const locale = useLocale() as Locale;
  const now = useNow();
  const search = useSearchParams();
  const me = useMe().data;
  const today = todayMmt(now);
  const [filter, setFilter] = useState<FilterValue>(() => {
    const { from, to, preset } = filterFromSearch(new URLSearchParams(search.toString()));
    return {
      ...(from === undefined ? {} : { from }),
      ...(to === undefined ? {} : { to }),
      ...(preset === undefined ? {} : { preset }),
    };
  });
  const [employeeId, setEmployeeId] = useState('');
  const [method, setMethod] = useState(ANY_METHOD);
  const [openOnly, setOpenOnly] = useState(false);
  const [voided, setVoided] = useState(false);
  const people = useAttendanceEmployees(branchId, today);
  const query: RecordsFilter = {
    branchId,
    employeeId: employeeId === '' ? null : employeeId,
    from: filter.from ?? null,
    to: filter.to ?? null,
    method: method === ANY_METHOD ? null : Number(method),
    open: openOnly,
    includeVoided: voided,
  };
  const list = useAttendanceRecords(query);
  const filtered =
    employeeId !== '' ||
    method !== ANY_METHOD ||
    openOnly ||
    voided ||
    filter.from !== undefined ||
    filter.to !== undefined;

  const open = (row: AttendanceRecordListItem) => (
    <Button
      variant="ghost"
      className="font-semibold text-primary underline"
      data-testid={`record-row-${row.id}`}
      onClick={() => onOpenRecord(row.id)}
    >
      <DataText>{row.employee.display_name}</DataText>
    </Button>
  );
  const times = (row: AttendanceRecordListItem) =>
    [
      formatTime(row.clock_in_at, { locale }),
      row.clock_out_at === null || row.clock_out_at === undefined
        ? t('my.open')
        : formatTime(row.clock_out_at, { locale }),
    ].join(' – ');
  const methodName = (row: AttendanceRecordListItem) =>
    row.method === AttendanceMethod.MANUAL ? t('method.manual') : t('method.qr');
  const flags = (row: AttendanceRecordListItem) => (
    <span className="flex flex-wrap gap-1">
      {row.method === AttendanceMethod.MANUAL ? <FlagChip flag="manual_attendance" /> : null}
      {row.late_minutes > 0 ? <FlagChip flag="attendance_late" /> : null}
      {(row.early_leave_minutes ?? 0) > 0 ? <FlagChip flag="attendance_early_leave" /> : null}
      {row.voided ? <span className="text-xs font-semibold">{t('my.voided')}</span> : null}
    </span>
  );
  const columns: readonly DataTableColumn<AttendanceRecordListItem>[] = [
    { key: 'employee', header: t('field.employee'), kind: 'custom', render: open },
    {
      key: 'date',
      header: t('field.date'),
      kind: 'text',
      value: (row) => formatDate(row.business_date, { locale }),
    },
    { key: 'times', header: t('field.times'), kind: 'text', value: times },
    { key: 'method', header: t('field.method'), kind: 'text', value: methodName },
    {
      key: 'distance',
      header: t('field.distance'),
      kind: 'text',
      value: (row) =>
        row.clock_in_distance_meters === null || row.clock_in_distance_meters === undefined
          ? ''
          : t('my.distance', { meters: row.clock_in_distance_meters }),
    },
    { key: 'flags', header: '', kind: 'custom', render: flags },
  ];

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
    body = <EmptyState title={filtered ? t('records.emptyFiltered') : t('records.empty')} />;
  } else {
    body = (
      <>
        <DataTable
          columns={columns}
          rows={list.items}
          rowKey={(row) => row.id}
          card={(row) => ({
            fields: [
              open(row),
              <span key="when">
                {formatDate(row.business_date, { locale })} · {times(row)}
              </span>,
              flags(row),
            ],
          })}
          userId={me?.user.id ?? ''}
          storageKey="team-attendance-records"
          loading={list.loading}
        />
        <Pagination list={list} />
      </>
    );
  }

  return (
    <div className="grid gap-4" data-testid="records-view">
      <div className="flex flex-col gap-3">
        <FilterBar value={filter} onChange={setFilter} presets={['custom']} />
        <ChoiceGroup
          label={t('field.employee')}
          data-testid="records-filter-employee"
          options={[
            { value: ALL_EMPLOYEES, label: t('filter.allEmployees') },
            ...(people.data ?? []).map((person) => ({
              value: person.id,
              label: person.display_name,
              testId: `records-filter-employee-${person.id}`,
            })),
          ]}
          value={employeeId === '' ? ALL_EMPLOYEES : employeeId}
          onChange={(next) => setEmployeeId(next === ALL_EMPLOYEES ? '' : next)}
        />
        <ChoiceGroup
          label={t('field.method')}
          data-testid="records-filter-method"
          options={[
            { value: ANY_METHOD, label: t('filter.anyMethod') },
            {
              value: String(AttendanceMethod.QR_GPS),
              label: t('method.qr'),
              testId: 'records-method-qr',
            },
            {
              value: String(AttendanceMethod.MANUAL),
              label: t('method.manual'),
              testId: 'records-method-manual',
            },
          ]}
          value={method}
          onChange={setMethod}
        />
        <div className="flex flex-wrap items-center gap-6">
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={openOnly}
              onChange={setOpenOnly}
              aria-label={t('filter.openOnly')}
              data-testid="records-filter-open"
            />
            {t('filter.openOnly')}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch
              checked={voided}
              onChange={setVoided}
              aria-label={t('filter.showVoided')}
              data-testid="records-filter-voided"
            />
            {t('filter.showVoided')}
          </label>
        </div>
      </div>
      {body}
    </div>
  );
}
