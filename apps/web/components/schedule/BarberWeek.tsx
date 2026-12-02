'use client';

import { Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  type BusinessDate,
  type Roster,
  formatDate,
  formatTime,
  formatWeekday,
} from '@point/shared';
import { Button, DataText } from '@point/ui';

import { type CellActions, Chips, Notices } from './RosterGrid';

// The barber view of Team › Schedule (AD-SCH-02 · AD-CAL-06 · AD-CAL-03 · design D6): one employee's week as a
// row per day, every branch's shifts of that day side by side. A shift at a branch the caller cannot see
// (`redacted`) is a hatched "At <branch>" block with its times, never a control; the others are the same chips
// as the branch grid, each with its branch, editable only where the caller's rights for that branch allow.
// Closure notices and the employee's leave blocks sit in the day.

/** Between the start and the end of a shift. */
const TO = ' – ';

/** The hatch of a block that is busy time elsewhere (AD-CAL-03). */
const HATCH =
  'bg-[repeating-linear-gradient(135deg,transparent_0,transparent_6px,color-mix(in_oklab,var(--muted-foreground)_30%,transparent)_6px,color-mix(in_oklab,var(--muted-foreground)_30%,transparent)_7px)]';

export function BarberWeek({
  employee,
  branchId,
  dates,
  roster,
  actions,
  branchName,
}: Readonly<{
  employee: { readonly id: string; readonly code: string };
  /** The branch of the screen: where "Add shift" adds. */
  branchId: string;
  dates: readonly BusinessDate[];
  roster: Roster;
  actions: CellActions;
  branchName: (branchId: string) => string;
}>) {
  const t = useTranslations('schedule');
  const locale = useLocale() as Locale;
  return (
    <div
      className="overflow-x-auto rounded-md border border-border"
      data-testid="roster-barber-scroll"
      role="region"
      aria-label={t('roster.title')}
    >
      <table className="w-full min-w-[28rem] border-collapse text-sm" data-testid="roster-barber">
        <tbody>
          {dates.map((date, index) => {
            const day = roster.items
              .filter((shift) => shift.employee_id === employee.id && shift.shift_date === date)
              .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
            const rights = actions.rightsOf(employee.id, date, branchId);
            const hereCount = day.filter((shift) => shift.branch_id === branchId).length;
            return (
              <tr
                key={date}
                className="border-t border-border first:border-t-0"
                data-testid={`roster-barber-day-${date}`}
              >
                <th scope="row" className="w-40 p-2 text-start align-top">
                  <div>{formatWeekday(index + 1, { locale })}</div>
                  <div className="font-normal text-muted-foreground">
                    {formatDate(date, { locale })}
                  </div>
                </th>
                <td className="p-2 align-top">
                  <div className="grid gap-1">
                    {day.map((shift) =>
                      shift.redacted === true ? (
                        <span
                          key={shift.id}
                          className={`rounded-md border border-dashed border-border px-2 py-1 text-sm ${HATCH}`}
                          data-testid={`roster-at-${shift.id}`}
                        >
                          {t('roster.atBranch', { branch: branchName(shift.branch_id) })}
                          {' · '}
                          {formatTime(shift.starts_at, { locale })}
                          {TO}
                          {formatTime(shift.ends_at, { locale })}
                        </span>
                      ) : (
                        <Chips
                          key={shift.id}
                          shifts={[shift]}
                          actions={actions}
                          branchName={branchName}
                        />
                      ),
                    )}
                    <Notices
                      roster={roster}
                      employeeId={employee.id}
                      date={date}
                      branchId={null}
                      branchName={branchName}
                    />
                    {rights.add || (hereCount === 0 && rights.reset) ? (
                      <Button
                        variant="ghost"
                        icon={<Plus aria-hidden />}
                        data-testid={`roster-add-${employee.code}-${date}`}
                        onClick={() => actions.onAdd(employee.id, date)}
                      >
                        {t('roster.addShift')}
                        {' · '}
                        <DataText>{branchName(branchId)}</DataText>
                      </Button>
                    ) : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
