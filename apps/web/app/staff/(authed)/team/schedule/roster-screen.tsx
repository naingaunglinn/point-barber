'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BusinessDate,
  type ScheduleWarning,
  type Shift,
  formatDate,
  localized,
  plusDays,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  EmptyState,
  ErrorState,
  LockBanner,
  PageHeader,
  Skeleton,
  useNow,
  useGuardedRouter,
} from '@point/ui';

import { ConflictsPanel } from '../../../../../components/schedule/ConflictsPanel';
import { PatternWarnings } from '../../../../../components/schedule/PatternWarnings';
import {
  BarberWeek,
  type CellActions,
  type GridEmployee,
  RosterGrid,
} from '../../../../../components/schedule/RosterGrid';
import { ShiftDialog } from '../../../../../components/schedule/ShiftDialog';
import { screenProblem } from '../../../../../lib/pos/problem';
import { useScheduleAccess } from '../../../../../lib/schedule/access';
import { cellRights } from '../../../../../lib/schedule/cell-rights';
import { useBranchEmployees, useConflicts, useRoster } from '../../../../../lib/schedule/queries';
import { mondayOf, weekDates, weekOfAddress } from '../../../../../lib/schedule/week';
import { useBranch } from '../../../../../lib/session/branch';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /team/schedule?branch=&week=&employee= — Team › Schedule, the roster (add-schedule-roster spec "The roster
// week view" · "The conflicts panel" · AD-SCH-02 · AD-LAY-05 · AD-CAL-06 · AD-STATE-01 … 03 · AD-DET-03 ·
// design D6): the header holds the branch selector (the branches of the caller's `schedule.*` grants), the
// week (Monday first, previous / next / this week) and the barber switch; below it the week grid, or one
// employee's week across the branches; below that the "Conflicts to fix" panel for `schedule.view⁺` holders.
// A write refetches the week and the panel (`useShiftWrite`), a `bookings_outside_shift` warning stays
// listed until the next write, and a 423 puts the period behind a lock banner and makes its cells read-only
// for the session. The address follows the three choices.

const DEFAULT_WINDOW_DAYS = 14;
const WHOLE_BRANCH = '';
/** Between the first and the last date of the week. */
const TO = ' – ';

type DialogState =
  | { readonly kind: 'add'; readonly employeeId: string; readonly date: BusinessDate }
  | { readonly kind: 'edit'; readonly shift: Shift };

export function RosterScreen() {
  const t = useTranslations('schedule');
  const tTeam = useTranslations('team.nav');
  const tCommon = useTranslations('common');
  const locale = useLocale() as Locale;
  const access = useScheduleAccess();
  const me = useMe().data;
  const context = useBranch();
  const router = useGuardedRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const today = todayMmt(useNow());
  const configured = me?.settings['booking.advance_window_days'];
  const advanceWindowDays = typeof configured === 'number' ? configured : DEFAULT_WINDOW_DAYS;

  const branches = (me?.branches_in_scope ?? []).filter((branch) => access.viewsAt(branch.id));
  const wanted = search.get('branch') ?? context.branchId;
  const branchId = branches.find((branch) => branch.id === wanted)?.id ?? branches[0]?.id ?? null;
  const monday = weekOfAddress(search.get('week')) ?? mondayOf(today);
  const employeeId = search.get('employee');
  const dates = weekDates(monday);
  const from = dates[0] ?? monday;
  const to = dates[6] ?? monday;

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [warnings, setWarnings] = useState<readonly ScheduleWarning[]>([]);
  const [locked, setLocked] = useState<{ start: BusinessDate; end: BusinessDate } | null>(null);

  const employees = useBranchEmployees(access.any ? branchId : null);
  const barberView = employeeId !== null;
  const roster = useRoster(
    access.any
      ? barberView
        ? { branchId: null, employeeId }
        : { branchId, employeeId: null }
      : { branchId: null, employeeId: null },
    from,
    to,
  );
  const conflicts = useConflicts(branchId, from, to, branchId !== null && access.viewsAt(branchId));

  if (!access.any) return <RefusedPage code="forbidden" />;

  const move = (next: {
    branch?: string | null;
    week?: BusinessDate;
    employee?: string | null;
  }) => {
    const query = new URLSearchParams();
    const nextBranch = next.branch === undefined ? branchId : next.branch;
    const nextEmployee = next.employee === undefined ? employeeId : next.employee;
    if (nextBranch !== null) query.set('branch', nextBranch);
    query.set('week', next.week ?? monday);
    if (nextEmployee !== null) query.set('employee', nextEmployee);
    router.replace(`${pathname}?${query.toString()}`);
  };

  const sorted: GridEmployee[] = [...(employees.data ?? [])]
    .sort((a, b) => a.employee_code.localeCompare(b.employee_code))
    .map((item) => ({
      id: item.id,
      code: item.employee_code,
      name: localized(item, 'name', locale),
    }));
  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((item) => item.id === id);
    return branch === undefined ? '' : localized(branch, 'name', locale);
  };
  const nameOf = (id: string) => sorted.find((item) => item.id === id)?.name ?? '';
  const ownId = me?.employee.id;

  const rightsOf: CellActions['rightsOf'] = (id, date, branch) =>
    cellRights(access, branch, {
      date,
      today,
      advanceWindowDays,
      own: id === ownId,
      locked,
    });
  const actions: CellActions = {
    rightsOf,
    onAdd: (id, date) => setDialog({ kind: 'add', employeeId: id, date }),
    onEdit: (shift) => setDialog({ kind: 'edit', shift }),
  };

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

  const selected = sorted.find((item) => item.id === employeeId);
  let body;
  if (branchId === null) {
    body = <EmptyState title={t('pattern.noEmployees')} />;
  } else if (roster.data === undefined && roster.isError) {
    body = failed(roster.error, () => roster.refetch());
  } else if (employees.data === undefined && employees.isError) {
    body = failed(employees.error, () => employees.refetch());
  } else if (roster.data === undefined || employees.data === undefined) {
    body = <Skeleton shape="text" count={6} />;
  } else if (barberView) {
    body =
      selected === undefined ? (
        <EmptyState title={t('pattern.chooseEmployee')} />
      ) : (
        <BarberWeek
          employee={selected}
          dates={dates}
          roster={roster.data}
          actions={actions}
          branchName={branchName}
          addBranchId={branchId}
        />
      );
  } else if (sorted.length === 0) {
    body = <EmptyState title={t('pattern.noEmployees')} />;
  } else {
    body = (
      <RosterGrid
        branchId={branchId}
        dates={dates}
        employees={sorted}
        roster={roster.data}
        actions={actions}
        patternHref={(id) => `/team/schedule/pattern?branch=${branchId}&employee=${id}`}
      />
    );
  }

  const dialogEmployee =
    dialog === null
      ? undefined
      : dialog.kind === 'add'
        ? dialog.employeeId
        : dialog.shift.employee_id;
  const dialogDate =
    dialog === null ? undefined : dialog.kind === 'add' ? dialog.date : dialog.shift.shift_date;
  const dialogBranch = dialog?.kind === 'edit' ? dialog.shift.branch_id : (branchId ?? '');

  return (
    <div className="grid w-full gap-6" data-testid="roster-screen">
      <title>{tTeam('schedule')}</title>
      <PageHeader title={tTeam('schedule')} />
      <div className="grid gap-3 lg:grid-cols-2">
        <ChoiceGroup
          label={t('pattern.branch')}
          options={branches.map((branch) => ({
            value: branch.id,
            label: localized(branch, 'name', locale),
            testId: `roster-branch-${branch.code}`,
          }))}
          value={branchId}
          onChange={(branch) => move({ branch, employee: null })}
          data-testid="roster-branch"
        />
        <ChoiceGroup
          label={t('pattern.employee')}
          options={[
            { value: WHOLE_BRANCH, label: t('roster.wholeBranch'), testId: 'roster-barber-all' },
            ...sorted.map((item) => ({
              value: item.id,
              label: item.name,
              testId: `roster-barber-${item.code}`,
            })),
          ]}
          value={employeeId ?? WHOLE_BRANCH}
          onChange={(next) => move({ employee: next === WHOLE_BRANCH ? null : next })}
          data-testid="roster-barber"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2" data-testid="roster-week">
        <Button
          variant="secondary"
          iconOnly
          icon={<ChevronLeft aria-hidden />}
          aria-label={tCommon('action.previous')}
          onClick={() => move({ week: plusDays(monday, -7) })}
          data-testid="roster-week-prev"
        />
        <Button
          variant="secondary"
          onClick={() => move({ week: mondayOf(today) })}
          data-testid="roster-week-today"
        >
          {tCommon('date.preset.thisWeek')}
        </Button>
        <Button
          variant="secondary"
          iconOnly
          icon={<ChevronRight aria-hidden />}
          aria-label={tCommon('action.next')}
          onClick={() => move({ week: plusDays(monday, 7) })}
          data-testid="roster-week-next"
        />
        <p className="font-semibold" data-testid="roster-week-label">
          {formatDate(from, { locale })}
          {TO}
          {formatDate(to, { locale })}
        </p>
      </div>
      {locked === null ? null : (
        <LockBanner
          message={t('roster.payrollLocked', {
            start: formatDate(locked.start, { locale }),
            end: formatDate(locked.end, { locale }),
          })}
        />
      )}
      <PatternWarnings warnings={warnings} branchName={branchName} />
      <h2 className="text-lg font-semibold">{t('roster.title')}</h2>
      {body}
      {branchId !== null && access.viewsAt(branchId) ? (
        <ConflictsPanel
          data={conflicts.data}
          error={conflicts.isError ? conflicts.error : null}
          onRetry={() => conflicts.refetch()}
          employeeName={nameOf}
        />
      ) : null}
      {dialog === null || dialogEmployee === undefined || dialogDate === undefined ? null : (
        <ShiftDialog
          key={dialog.kind === 'edit' ? dialog.shift.id : `${dialogEmployee}-${dialogDate}`}
          employeeId={dialogEmployee}
          employeeName={nameOf(dialogEmployee)}
          date={dialogDate}
          branchId={dialogBranch}
          {...(dialog.kind === 'edit' ? { shift: dialog.shift } : {})}
          rights={rightsOf(dialogEmployee, dialogDate, dialogBranch)}
          branchesAllowed={(id) =>
            dialog.kind === 'edit' ? access.updatesAt(id) : access.createsAt(id)
          }
          branchName={branchName}
          dayShifts={(roster.data?.items ?? []).filter(
            (item) => item.employee_id === dialogEmployee && item.shift_date === dialogDate,
          )}
          onClose={() => setDialog(null)}
          onWritten={setWarnings}
          onLocked={setLocked}
        />
      )}
    </div>
  );
}
