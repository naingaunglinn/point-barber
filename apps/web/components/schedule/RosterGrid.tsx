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
} from '@point/shared';
import { Button, DataText } from '@point/ui';

import type { CellRights } from '../../lib/schedule/cell-rights';

// The week grid of Team › Schedule (AD-SCH-02 · AD-LAY-06 · design D6): a row per employee, a column per day,
// each cell with the day's shifts at the branch as 12-hour chips, a mark on manual days, the closure notice and
// the leave blocks of the read. A chip is a button only where the caller may edit it, an empty cell offers
// "Add shift" only where the caller may add one. The first column stays while the grid scrolls in its card.
// The barber view (one employee across the branches, "At <branch>" blocks) is `BarberWeek`, which shares
// the chips and the notices.

/** Between the start and the end of a shift. */
const TO = ' – ';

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

/** The shift chips of a cell; `branchName` puts the branch before the hours (the barber view). */
export function Chips({
  shifts,
  actions,
  branchName,
}: Readonly<{
  shifts: readonly Shift[];
  actions: CellActions;
  branchName?: (branchId: string) => string;
}>) {
  const t = useTranslations('schedule');
  const locale = useLocale() as Locale;
  return shifts.map((shift) => {
    const hours = `${formatTime(shift.starts_at, { locale })}${TO}${formatTime(shift.ends_at, { locale })}`;
    const manual = shift.source === 2;
    const body = (
      <>
        {branchName === undefined ? null : (
          <span className="me-1 font-semibold">
            <DataText>{branchName(shift.branch_id)}</DataText>
            {' · '}
          </span>
        )}
        <span>{hours}</span>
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
      <Button
        key={shift.id}
        variant="secondary"
        className="h-auto justify-start text-start font-normal"
        data-testid={`roster-shift-${shift.id}`}
        onClick={() => actions.onEdit(shift)}
      >
        {body}
      </Button>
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

/** The closure notice and the leave blocks of an employee's day; `branchName` names the closed branch. */
export function Notices({
  roster,
  employeeId,
  date,
  branchId,
  branchName,
}: Readonly<{
  roster: Roster;
  employeeId: string;
  date: BusinessDate;
  branchId: string | null;
  branchName?: (branchId: string) => string;
}>) {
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
          {branchName === undefined ? null : (
            <>
              <DataText>{branchName(closure.branch_id)}</DataText>
              {' · '}
            </>
          )}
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
      role="region"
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
                      <Chips shifts={shifts} actions={actions} />
                      <Notices
                        roster={roster}
                        employeeId={employee.id}
                        date={date}
                        branchId={branchId}
                      />
                      {rights.add || (shifts.length === 0 && rights.reset) ? (
                        <Button
                          variant="ghost"
                          icon={<Plus aria-hidden />}
                          data-testid={`roster-add-${employee.code}-${date}`}
                          onClick={() => actions.onAdd(employee.id, date)}
                        >
                          {t('roster.addShift')}
                        </Button>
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
