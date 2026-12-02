'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BranchAssignment,
  type BusinessDate,
  type ScheduleWarning,
  type Shift,
  SHIFT_NOTE_MAX,
  formatDate,
  formatTime,
  localized,
  shiftCreateSchema,
  toMmtIsoMillis,
} from '@point/shared';
import { Button, ChoiceGroup, DataText, Dialog, FormAlert, TextInput } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import type { CellRights } from '../../lib/schedule/cell-rights';
import { useAssignments, useShiftWrite } from '../../lib/schedule/queries';
import { TimeField } from './TimeField';

// The add / edit shift dialog of Team › Schedule (AD-SCH-02 · AD-FORM-04 / 15 · design D6): the branch among
// the employee's assignments where the caller holds the code, 12-hour start and end in 5-minute steps, and
// the buttons Save · Remove · Use the pattern · Cancel — each shown only when the caller's rights for the
// cell allow it. A refusal that names no field (`self_action`, `outside_window`, `conflict`, 403, 423) is an
// alert in the dialog; `end_before_start` and the 409 `shift_overlap` show under the times. A write is never
// optimistic: the dialog closes on the server's answer, handing the warnings to the screen.

type Problem = { readonly code: string; readonly request_id: string };

export interface ShiftDialogProps {
  readonly employeeId: string;
  readonly employeeName: string;
  readonly date: BusinessDate;
  /** The branch the grid shows: the first choice of a new shift. */
  readonly branchId: string;
  /** The shift being edited; absent = add. */
  readonly shift?: Shift;
  /** The caller's rights for this cell. */
  readonly rights: CellRights;
  /** The caller's branch rights, for the branch options. */
  readonly branchesAllowed: (branchId: string) => boolean;
  readonly branchName: (branchId: string) => string;
  /** The employee's active shifts of the date, to word a gap refusal. */
  readonly dayShifts: readonly Shift[];
  readonly onClose: () => void;
  readonly onWritten: (warnings: readonly ScheduleWarning[]) => void;
  /** A 423: the period read-only for the session. */
  readonly onLocked: (period: { start: BusinessDate; end: BusinessDate }) => void;
}

const hhmm = (instant: string): string => instant.slice(11, 16);

function periodOf(context: unknown): { start: BusinessDate; end: BusinessDate } | null {
  if (typeof context !== 'object' || context === null || !('period' in context)) return null;
  const { period } = context;
  if (typeof period !== 'object' || period === null) return null;
  const start = 'start' in period ? period.start : undefined;
  const end = 'end' in period ? period.end : undefined;
  return typeof start === 'string' && typeof end === 'string' ? { start, end } : null;
}

export function ShiftDialog(props: ShiftDialogProps) {
  const { employeeId, employeeName, date, shift, rights, dayShifts } = props;
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const write = useShiftWrite();
  const assignments = useAssignments(employeeId);
  const [branch, setBranch] = useState<string | null>(shift?.branch_id ?? props.branchId);
  const [start, setStart] = useState<string | null>(
    shift === undefined ? null : hhmm(shift.starts_at),
  );
  const [end, setEnd] = useState<string | null>(shift === undefined ? null : hhmm(shift.ends_at));
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [fieldCode, setFieldCode] = useState<string | null>(null);
  const [gap, setGap] = useState<Record<string, string | number> | undefined>(undefined);

  const branches = [
    ...new Map(
      (assignments.data ?? [])
        .filter((a: BranchAssignment) => props.branchesAllowed(a.branch.id))
        .map((a) => [a.branch.id, a.branch]),
    ).values(),
  ];
  const options = branches.map((item) => ({
    value: item.id,
    label: localized(item, 'name', locale),
    testId: `shift-branch-${item.code}`,
  }));

  const refuse = (error: unknown) => {
    const refused =
      error instanceof ApiProblem
        ? error.problem
        : { code: 'unknown', request_id: '', context: undefined };
    const wire = (error instanceof ApiProblem ? error.problem.errors : undefined) ?? [];
    const onTime = wire.find((item) => item.field === 'end_time' || item.field === 'start_time');
    setGap(undefined);
    if (onTime !== undefined) {
      setFieldCode(onTime.code);
      setProblem(null);
      return;
    }
    setFieldCode(refused.code === 'shift_overlap' ? refused.code : null);
    if (refused.code === 'payroll_finalized') {
      const period = periodOf(refused.context);
      if (period !== null) props.onLocked(period);
    }
    if (refused.code === 'cross_branch_gap') {
      const context = refused.context;
      const other = dayShifts.find(
        (item) =>
          typeof context === 'object' &&
          context !== null &&
          'after_segment' in context &&
          item.id === context.after_segment,
      );
      const needed =
        typeof context === 'object' && context !== null && 'needed' in context
          ? Number(context.needed)
          : 0;
      setGap({
        needed,
        branchA: props.branchName(other?.branch_id ?? ''),
        endA: formatTime(other?.ends_at ?? '00:00', { locale }),
        branchB: props.branchName(branch ?? ''),
        startB: formatTime(start ?? '00:00', { locale }),
      });
    }
    if (refused.code !== 'shift_overlap') {
      setProblem({ code: refused.code, request_id: refused.request_id });
    } else {
      setProblem(null);
    }
  };

  const done = (result: { warnings: readonly ScheduleWarning[] }) => {
    props.onWritten(result.warnings);
    props.onClose();
  };

  const save = () => {
    setProblem(null);
    setFieldCode(null);
    if (branch === null || start === null || end === null) {
      setFieldCode('required');
      return;
    }
    if (shift === undefined) {
      const body = {
        employee_id: employeeId,
        branch_id: branch,
        shift_date: date,
        start_time: start,
        end_time: end,
      };
      const parsed = shiftCreateSchema.safeParse(body);
      if (!parsed.success) {
        setFieldCode('end_before_start');
        return;
      }
      write.mutate({ kind: 'create', body: parsed.data }, { onSuccess: done, onError: refuse });
      return;
    }
    if (end <= start) {
      setFieldCode('end_before_start');
      return;
    }
    write.mutate(
      {
        kind: 'update',
        id: shift.id,
        body: {
          ...(branch === shift.branch_id ? {} : { branch_id: branch }),
          ...(start === hhmm(shift.starts_at) ? {} : { start_time: start }),
          ...(end === hhmm(shift.ends_at) ? {} : { end_time: end }),
          expected_updated_at: toMmtIsoMillis(shift.updated_at),
        },
      },
      { onSuccess: done, onError: refuse },
    );
  };

  const usePattern = () => {
    setProblem(null);
    setFieldCode(null);
    write.mutate(
      { kind: 'reset', body: { employee_id: employeeId, date } },
      { onSuccess: done, onError: refuse },
    );
  };

  const remove = () => {
    if (shift === undefined) return;
    setProblem(null);
    setFieldCode(null);
    write.mutate(
      {
        kind: 'archive',
        id: shift.id,
        body: note.trim() === '' ? {} : { note: note.trim() },
      },
      { onSuccess: done, onError: refuse },
    );
  };

  const timeError = fieldCode === null ? undefined : { code: fieldCode };
  const editing = shift !== undefined;
  const mayWrite = editing ? rights.edit : rights.add;
  const mayReset = rights.reset && (!editing || shift.source === 2);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      title={`${editing ? t('schedule.roster.editShift') : t('schedule.roster.addShift')} · ${employeeName}`}
      description={formatDate(date, { locale, weekday: true })}
      footer={
        <>
          <Button variant="secondary" onClick={props.onClose} data-testid="shift-cancel">
            {t('common.action.cancel')}
          </Button>
          {mayReset ? (
            <Button
              variant="secondary"
              onClick={usePattern}
              disabled={write.isPending}
              data-testid="shift-use-pattern"
            >
              {t('schedule.roster.usePattern')}
            </Button>
          ) : null}
          {editing && rights.remove ? (
            <Button
              variant="destructive"
              onClick={remove}
              disabled={write.isPending}
              data-testid="shift-remove"
            >
              {t('schedule.roster.remove')}
            </Button>
          ) : null}
          {mayWrite ? (
            <Button onClick={save} disabled={write.isPending} data-testid="shift-save">
              {t('common.action.save')}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="grid gap-4" data-testid="shift-dialog">
        {problem === null ? null : (
          <FormAlert
            problem={problem}
            {...(gap === undefined ? {} : { params: gap })}
            data-testid="shift-alert"
          />
        )}
        {mayWrite ? (
          <>
            <ChoiceGroup
              label={t('schedule.pattern.branch')}
              options={options}
              value={branch}
              onChange={setBranch}
              data-testid="shift-branch"
            />
            <TimeField
              label={t('schedule.pattern.start')}
              value={start}
              onChange={setStart}
              testId="shift-start"
            />
            <TimeField
              label={t('schedule.pattern.end')}
              value={end}
              onChange={setEnd}
              testId="shift-end"
            />
            {timeError === undefined ? null : (
              <p role="alert" className="text-sm text-destructive" data-testid="shift-field-error">
                {t(`error.${timeError.code === 'required' ? 'required' : timeError.code}`)}
              </p>
            )}
          </>
        ) : (
          <p data-testid="shift-readonly">
            <DataText>{props.branchName(shift?.branch_id ?? props.branchId)}</DataText>
          </p>
        )}
        {editing && rights.remove ? (
          <div className="grid gap-1.5">
            <label className="text-sm font-semibold" htmlFor="shift-note">
              {t('schedule.roster.note')}
            </label>
            <TextInput
              id="shift-note"
              value={note}
              onChange={setNote}
              maxLength={SHIFT_NOTE_MAX}
              data-testid="shift-note"
            />
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
