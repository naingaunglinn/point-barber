'use client';

import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  type BusinessDate,
  type LeaveBlock,
  type Roster,
  type Shift,
  formatDate,
  formatTime,
  formatWeekday,
  localized,
} from '@point/shared';
import { DataText } from '@point/ui';

import type { CellRights } from '../../lib/schedule/cell-rights';

// The week grid of Team › Schedule (AD-SCH-02 · AD-CAL-03 · AD-CAL-06 · AD-LAY-06 · design D6): one row per
// employee (the caller sorts them by employee code), one column per day, each cell with that day's shifts at
// the branch as "9:00 AM – 9:00 PM" chips, a mark on manual days, the day's closure notice and the leave
// blocks the read returns. The first column stays while the grid scrolls inside its card (below 1,024 px). A
// shift chip is a button only where the caller may edit it; an empty cell offers "Add shift" only where the
// caller may add one. The same cell is used by the barber view, which lists one employee's days across the
// branches, with the rows of a branch the caller cannot see as hatched "At <branch>" blocks.

/** Between the start and the end of a shift. */
const TO = ' – ';
const HATCH =
  '[background-image:repeating-linear-gradient(45deg,transparent_0,transparent_4px,var(--color-border)_4px,var(--color-border)_5px)]';

export interface GridEmployee {
  readonly id: string;
  readonly code: string;
  readonly name: string;
}

export interface CellActions {
  readonly rightsOf: (employeeId: string, date: BusinessDate, branchId: string) => CellRights;
  readonly onAdd: (employeeId: string, date: BusinessDate) => void;
  readonly onEdit: (shift: Shift) => void;
}

function Chips({
  shifts,
  actions,
  branchName,
  code,
}: Readonly<{
  shifts: readonly Shift[];
  actions: CellActions;
  branchName?: (branchId: string) => string;
  code: string;
}>) {
  const t = useTranslations('schedule');
  const locale = useLocale() as Locale;
  return shifts.map((shift) => {
    const hours = `${formatTime(shift.starts_at, { locale })}${TO}${formatTime(shift.ends_at, { locale })}`;
    if (shift.redacted === true) {
      return (
        <span
          key={shift.id}
          className={`rounded-md border border-border px-2 py-1 text-sm text-muted-foreground ${HATCH}`}
          data-testid={`roster-hidden-${shift.id}`}
        >
          {t('roster.atBranch', { branch: branchName?.(shift.branch_id) ?? '' })} · {hours}
        </span>
      );
    }
    const manual = shift.source === 2;
    const body = (
      <>
        <span>{hours}</span>
        {branchName === undefined ? null : (
          <>
            {' · '}
            <DataText>{branchName(shift.branch_id)}</DataText>
          </>
        )}
        {manual ? (
          <span
            className="ms-1 rounded-full border border-border bg-muted px-1.5 text-xs font-semibold"
            data-testid={`roster-manual-${shift.id}`}
          >
            {t('roster.manual')}
          </span>
        ) : null}
      </>
    );
    const edit = actions.rightsOf(shift.employee_id, shift.shift_date, shift.branch_id).edit;
    return edit ? (
      <button
        key={shift.id}
        type="button"
        className="min-h-11 rounded-md border border-border px-2 py-1 text-start text-sm hover:bg-muted"
        data-testid={`roster-shift-${shift.id}`}
        aria-label={`${t('roster.editShift')}: ${code} ${hours}`}
        onClick={() => actions.onEdit(shift)}
      >
        {body}
      </button>
    ) : (
      <span
        key={shift.id}
        className="rounded-md border border-border px-2 py-1 text-sm"
        data-testid={`roster-shift-${shift.id}`}
      >
        {body}
      </span>
    );
  });
}

function Notices({
  roster,
  employeeId,
  date,
  branchId,
}: Readonly<{ roster: Roster; employeeId: string; date: BusinessDate; branchId: string | null }>) {
  const t = useTranslations('schedule');
  const locale = useLocale() as Locale;
  const closure = roster.closures.find(
    (entry) => entry.date === date && (branchId === null || entry.branch_id === branchId),
  );
  const leaves: LeaveBlock[] = roster.leaves.filter(
    (leave) => leave.employee_id === employeeId && leave.start_at.slice(0, 10) === date,
  );
  return (
    <>
      {closure === undefined ? null : (
        <span className="text-xs text-muted-foreground" data-testid={`roster-closure-${date}`}>
          {t('my.closed')}
          {' · '}
          <DataText>
            {locale === 'en' && closure.notice_en != null
              ? closure.notice_en
              : (closure.notice_mm ?? '')}
          </DataText>
        </span>
      )}
      {leaves.map((leave) => (
        <span
          key={`${leave.leave_id}-${leave.start_at}`}
          className="text-xs text-muted-foreground"
          data-testid={`roster-leave-${leave.leave_id}`}
        >
          {t('conflicts.reason.on_leave')} · {formatTime(leave.start_at, { locale })}
          {TO}
          {formatTime(leave.end_at, { locale })}
        </span>
      ))}
    </>
  );
}

/** The branch week: employees × seven days. */
export function RosterGrid({
  branchId,
  dates,
  employees,
  roster,
  actions,
  patternHref,
}: Readonly<{
  branchId: string;
  dates: readonly BusinessDate[];
  employees: readonly GridEmployee[];
  roster: Roster;
  actions: CellActions;
  /** Where an employee's name leads: the weekly pattern page. */
  patternHref: (employeeId: string) => string;
}>) {
  const t = useTranslations('schedule');
  const locale = useLocale() as Locale;
  return (
    <div
      className="overflow-x-auto rounded-md border border-border"
      data-testid="roster-scroll"
      tabIndex={0}
      aria-label={t('roster.title')}
    >
      <table className="w-full min-w-[56rem] border-collapse text-sm" data-testid="roster-grid">
        <thead>
          <tr>
            <th scope="col" className="sticky start-0 z-10 bg-background p-2 text-start">
              {t('pattern.employee')}
            </th>
            {dates.map((date, index) => (
              <th
                key={date}
                scope="col"
                className="p-2 text-start"
                data-testid={`roster-day-${date}`}
              >
                <div>{formatWeekday(index + 1, { locale })}</div>
                <div className="font-normal text-muted-foreground">
                  {formatDate(date, { locale })}
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {employees.map((employee) => (
            <tr
              key={employee.id}
              className="border-t border-border"
              data-testid={`roster-row-${employee.code}`}
            >
              <th scope="row" className="sticky start-0 z-10 bg-background p-2 text-start">
                <Link
                  href={patternHref(employee.id)}
                  className="font-semibold underline"
                  data-testid={`roster-name-${employee.code}`}
                >
                  <DataText>{employee.name}</DataText>
                </Link>
              </th>
              {dates.map((date) => {
                const shifts = roster.items.filter(
                  (shift) =>
                    shift.employee_id === employee.id &&
                    shift.shift_date === date &&
                    shift.branch_id === branchId,
                );
                const rights = actions.rightsOf(employee.id, date, branchId);
                return (
                  <td
                    key={date}
                    className="align-top p-2"
                    data-testid={`roster-cell-${employee.code}-${date}`}
                  >
                    <div className="grid gap-1">
                      <Chips shifts={shifts} actions={actions} code={employee.code} />
                      <Notices
                        roster={roster}
                        employeeId={employee.id}
                        date={date}
                        branchId={branchId}
                      />
                      {rights.add || (shifts.length === 0 && rights.reset) ? (
                        <button
                          type="button"
                          className="flex min-h-11 items-center gap-1 rounded-md px-2 text-muted-foreground hover:bg-muted"
                          data-testid={`roster-add-${employee.code}-${date}`}
                          aria-label={`${t('roster.addShift')}: ${employee.code} ${formatDate(date, { locale })}`}
                          onClick={() => actions.onAdd(employee.id, date)}
                        >
                          <Plus aria-hidden className="size-4" />
                          {shifts.length === 0 ? t('roster.addShift') : null}
                        </button>
                      ) : null}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One employee's week across the branches: a row per day. */
export function BarberWeek({
  employee,
  dates,
  roster,
  actions,
  branchName,
  addBranchId,
}: Readonly<{
  employee: GridEmployee;
  dates: readonly BusinessDate[];
  roster: Roster;
  actions: CellActions;
  branchName: (branchId: string) => string;
  /** The branch a new shift opens on: the one the header shows. */
  addBranchId: string;
}>) {
  const t = useTranslations('schedule');
  const locale = useLocale() as Locale;
  return (
    <ol className="grid gap-2" data-testid="roster-barber-week">
      {dates.map((date) => {
        const shifts = roster.items.filter(
          (shift) => shift.employee_id === employee.id && shift.shift_date === date,
        );
        const rights = actions.rightsOf(employee.id, date, addBranchId);
        return (
          <li
            key={date}
            className="grid gap-1 rounded-md border border-border p-3"
            data-testid={`roster-cell-${employee.code}-${date}`}
          >
            <h2 className="font-semibold">{formatDate(date, { locale, weekday: true })}</h2>
            <div className="flex flex-wrap gap-2">
              <Chips
                shifts={shifts}
                actions={actions}
                branchName={branchName}
                code={employee.code}
              />
            </div>
            <Notices roster={roster} employeeId={employee.id} date={date} branchId={null} />
            {shifts.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('pattern.dayOff')}</p>
            ) : null}
            {rights.add || (shifts.length === 0 && rights.reset) ? (
              <button
                type="button"
                className="flex min-h-11 w-fit items-center gap-1 rounded-md px-2 text-muted-foreground hover:bg-muted"
                data-testid={`roster-add-${employee.code}-${date}`}
                data-branch={addBranchId}
                onClick={() => actions.onAdd(employee.id, date)}
              >
                <Plus aria-hidden className="size-4" />
                {t('roster.addShift')}
              </button>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
