'use client';

import { Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BranchAssignment,
  type BusinessDate,
  type PatternSet,
  type ScheduleWarning,
  errorMessageKey,
  formatTime,
  formatWeekday,
  localized,
  nextBusinessDate,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  DataText,
  DateInput,
  FormAlert,
  toast,
  useNow,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useScheduleAccess } from '../../lib/schedule/access';
import {
  type Draft,
  type DraftSegment,
  type PatternFieldError,
  WEEKDAYS,
  bodyOf,
  draftOf,
  errorOf,
  missingOf,
  newSegment,
  schemaErrorsOf,
  snapshotOf,
} from '../../lib/schedule/pattern-form';
import { useSavePattern } from '../../lib/schedule/queries';
import { useMe } from '../../lib/session/use-me';
import { PatternWarnings } from './PatternWarnings';
import { TimeField } from './TimeField';

// The weekly pattern editor (add-schedule-patterns spec "The weekly pattern editor" · AD-SCH-01 · AD-FORM-04 /
// 08 / 14 / 15 · AD-PERM-02 · AD-TOAST-01 · owner PT3 · design D9 · tasks 6.3 / 6.4): seven weekday rows,
// Monday first, each with its segments (branch from the employee's assignments, start and end in 12-hour
// times of 5 minutes) and "Add time" / remove; a "From" date opening on tomorrow and an optional "Until".
// The employee page's Schedule tab (part B3) mounts this component fixed to its employee. Field errors show
// under their segment; `self_action`, `effective_date_past` and a refusal show as an alert on top and keep the
// form; a save shows the AD-SCH-01 sentence and the warnings. Without `schedule.update` over the branches of
// the pattern the segments are text, with no Save.

/** Between the start and the end of a segment. */
const TO = ' – ';

type Problem = { readonly code: string; readonly request_id: string };

export interface WeeklyPatternEditorProps {
  readonly employeeId: string;
  /** The employee's name in the UI language, for "Assign {name} to {branch} first". */
  readonly employeeName: string;
  /** The set effective today (P2.PAT.01), or the empty answer of owner PT1. */
  readonly set: PatternSet;
  /** The employee's branch assignments, ended ones included (P1.EMP.06). */
  readonly assignments: readonly BranchAssignment[];
}

export function WeeklyPatternEditor({
  employeeId,
  employeeName,
  set,
  assignments,
}: WeeklyPatternEditorProps) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const access = useScheduleAccess();
  const me = useMe().data;
  const save = useSavePattern(employeeId);
  const today = todayMmt(useNow());
  const tomorrow = nextBusinessDate(today);
  const [draft, setDraft] = useState<Draft>(() => draftOf(set, tomorrow));
  const baseline = useRef(snapshotOf(draft));
  const [errors, setErrors] = useState<readonly PatternFieldError[]>([]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [warnings, setWarnings] = useState<readonly ScheduleWarning[]>([]);
  const messageId = useId();
  useUnsavedChanges(snapshotOf(draft) !== baseline.current);

  const branches = new Map<string, { id: string; name_mm: string; name_en: string | null }>();
  for (const branch of me?.branches_in_scope ?? []) branches.set(branch.id, branch);
  for (const assignment of assignments) branches.set(assignment.branch.id, assignment.branch);
  const branchName = (id: string) => {
    const branch = branches.get(id);
    return branch === undefined ? id : localized(branch, 'name', locale);
  };
  // The branches a segment may be saved at: the employee's, where the caller holds `schedule.update`.
  const options = [...new Map(assignments.map((a) => [a.branch.id, a.branch])).values()]
    .filter((branch) => access.updatesAt(branch.id))
    .map((branch) => ({
      value: branch.id,
      label: localized(branch, 'name', locale),
      testId: `pattern-branch-option-${branch.code}`,
    }));
  // P2.PAT.02 needs the code over every branch of the old and the new segments (design D3 step 4).
  const editable =
    options.length > 0 &&
    set.days.every((day) => day.segments.every((s) => access.updatesAt(s.branch_id)));

  const setDay = (day: number, change: (segments: readonly DraftSegment[]) => DraftSegment[]) =>
    setDraft((now) => ({ ...now, days: { ...now.days, [day]: change(now.days[day] ?? []) } }));
  const patch = (day: number, index: number, part: Partial<DraftSegment>) =>
    setDay(day, (segments) => segments.map((s, i) => (i === index ? { ...s, ...part } : s)));

  const submit = () => {
    setProblem(null);
    const missing = missingOf(draft);
    const built = bodyOf(draft);
    if (missing.length > 0 || built === null) {
      setErrors(missing);
      return;
    }
    const found = schemaErrorsOf(built);
    setErrors(found);
    if (found.length > 0) return;
    save.mutate(built.body, {
      onSuccess: (saved) => {
        baseline.current = snapshotOf(draft);
        setWarnings(saved.warnings);
        toast.success(t('schedule.pattern.saved'));
      },
      onError: (error) => {
        const refusal =
          error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' };
        const wire = (error instanceof ApiProblem ? error.problem.errors : undefined) ?? [];
        const mapped = wire.flatMap((item) => errorOf(item, built.weekdays) ?? []);
        setErrors(mapped);
        // A refusal with no field to show it under is the alert's (self_action, effective_date_past, 403).
        if (mapped.length === 0) setProblem({ code: refusal.code, request_id: refusal.request_id });
      },
    });
  };

  const textOf = (error: PatternFieldError): string => {
    const day = typeof error.at === 'object' ? draft.days[error.at.day] : undefined;
    if (error.code === 'cross_branch_gap' && typeof error.at === 'object' && day !== undefined) {
      const later = day[error.at.index];
      const earlier = day[Number(error.params?.after_segment)];
      return t('error.cross_branch_gap', {
        needed: Number(error.params?.needed),
        branchA: branchName(earlier?.branch_id ?? ''),
        endA: formatTime(earlier?.end_time ?? '00:00', { locale }),
        branchB: branchName(later?.branch_id ?? ''),
        startB: formatTime(later?.start_time ?? '00:00', { locale }),
      });
    }
    if (error.code === 'not_assigned_to_branch' && typeof error.at === 'object') {
      const branch = day?.[error.at.index]?.branch_id ?? '';
      return t('schedule.pattern.assignFirst', {
        name: employeeName,
        branch: branchName(branch),
      });
    }
    return t(errorMessageKey(error.code));
  };
  const errorsAt = (at: PatternFieldError['at']) =>
    errors.filter((e) =>
      typeof at === 'string'
        ? e.at === at
        : typeof e.at === 'object' && e.at.day === at.day && e.at.index === at.index,
    );

  return (
    <div className="grid gap-4" data-testid="pattern-editor" id={messageId}>
      {problem === null ? null : <FormAlert problem={problem} data-testid="pattern-alert" />}
      <div className="grid gap-3 sm:grid-cols-2">
        <DatePart
          label={t('schedule.pattern.from')}
          value={draft.from}
          min={today}
          disabled={!editable}
          onChange={(from) => setDraft((now) => ({ ...now, from }))}
          errors={errorsAt('from').map(textOf)}
          testId="pattern-from"
        />
        <DatePart
          label={t('schedule.pattern.until')}
          value={draft.until}
          {...(draft.from === null ? {} : { min: draft.from })}
          disabled={!editable}
          onChange={(until) => setDraft((now) => ({ ...now, until }))}
          errors={errorsAt('until').map(textOf)}
          testId="pattern-until"
        />
      </div>
      {editable ? null : (
        <p className="text-sm text-muted-foreground" data-testid="pattern-read-only">
          {t('schedule.pattern.readOnly')}
        </p>
      )}
      <ol className="grid gap-3">
        {WEEKDAYS.map((day) => {
          const weekday = formatWeekday(day, { locale });
          const segments = draft.days[day] ?? [];
          return (
            <li
              key={day}
              className="grid gap-2 rounded-md border border-border p-3"
              data-testid={`pattern-day-${String(day)}`}
            >
              <h3 className="font-semibold">{weekday}</h3>
              {segments.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t('schedule.pattern.dayOff')}</p>
              ) : null}
              {segments.map((segment, index) => {
                const at = { day, index };
                const own = errorsAt(at);
                const key = `pattern-segment-${String(day)}-${String(index)}`;
                const noteId = `${messageId}-${key}`;
                const mark = own.length > 0 ? { invalidBy: noteId } : {};
                const label = (part: string) => `${weekday} ${String(index + 1)} — ${part}`;
                return !editable ? (
                  <p key={segment.key} data-testid={key}>
                    <DataText>{branchName(segment.branch_id ?? '')}</DataText>
                    {' · '}
                    {formatTime(segment.start_time ?? '00:00', { locale })}
                    {TO}
                    {formatTime(segment.end_time ?? '00:00', { locale })}
                  </p>
                ) : (
                  <div key={segment.key} className="grid gap-2" data-testid={key}>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto_auto] sm:items-start">
                      <ChoiceGroup
                        aria-label={label(t('schedule.pattern.branch'))}
                        options={options}
                        value={segment.branch_id}
                        onChange={(branch_id) => patch(day, index, { branch_id })}
                        {...mark}
                        data-testid={`${key}-branch`}
                      />
                      <TimeField
                        label={label(t('schedule.pattern.start'))}
                        value={segment.start_time}
                        onChange={(start_time) => patch(day, index, { start_time })}
                        {...mark}
                        testId={`${key}-start`}
                      />
                      <TimeField
                        label={label(t('schedule.pattern.end'))}
                        value={segment.end_time}
                        onChange={(end_time) => patch(day, index, { end_time })}
                        {...mark}
                        testId={`${key}-end`}
                      />
                      <Button
                        variant="ghost"
                        aria-label={label(t('schedule.pattern.removeSegment'))}
                        onClick={() => setDay(day, (list) => list.filter((_, i) => i !== index))}
                        data-testid={`${key}-remove`}
                      >
                        <Trash2 aria-hidden className="size-4" />
                      </Button>
                    </div>
                    {own.length === 0 ? null : (
                      <p
                        id={noteId}
                        role="alert"
                        className="text-sm text-destructive"
                        data-testid={`${key}-error`}
                      >
                        {[...new Set(own.map(textOf))].join(' ')}
                      </p>
                    )}
                  </div>
                );
              })}
              {editable ? (
                <div>
                  <Button
                    variant="secondary"
                    onClick={() => setDay(day, (list) => [...list, newSegment()])}
                    data-testid={`pattern-add-${String(day)}`}
                  >
                    <Plus aria-hidden className="size-4" />
                    {t('schedule.pattern.addSegment')}
                  </Button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>
      {editable ? (
        <div>
          <Button
            variant="primary"
            onClick={submit}
            disabled={save.isPending}
            data-testid="pattern-save"
          >
            {t('common.action.save')}
          </Button>
        </div>
      ) : null}
      <PatternWarnings warnings={warnings} branchName={branchName} />
    </div>
  );
}

/** A date of the header with its message under it — "From" / "Until" (AD-FORM-04). */
function DatePart({
  label,
  value,
  min,
  disabled,
  onChange,
  errors,
  testId,
}: Readonly<{
  label: string;
  value: BusinessDate | null;
  min?: BusinessDate;
  disabled: boolean;
  onChange: (value: BusinessDate | null) => void;
  errors: readonly string[];
  testId: string;
}>) {
  const id = useId();
  return (
    <div className="grid gap-1" data-testid={testId}>
      <span className="text-sm font-medium">{label}</span>
      <DateInput
        id={id}
        aria-label={label}
        value={value}
        onChange={onChange}
        {...(min === undefined ? {} : { min })}
        disabled={disabled}
        {...(errors.length > 0
          ? { 'aria-invalid': true as const, 'aria-describedby': `${id}-error` }
          : {})}
      />
      {errors.length === 0 ? null : (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {errors.join(' ')}
        </p>
      )}
    </div>
  );
}
