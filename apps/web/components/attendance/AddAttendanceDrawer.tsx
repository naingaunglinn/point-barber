'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type AttendanceRecord,
  type BusinessDate,
  ClientMessageCode,
  ErrorCode,
  ManualReason,
  type Problem,
  formatTime,
  formatTimeRange,
  localized,
  mmtInstant,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ChoiceGroup,
  DateInput,
  Drawer,
  FormAlert,
  FormField,
  TextInput,
  toast,
  useNow,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useRecordsAccess } from '../../lib/attendance/records-access';
import {
  useAttendanceEmployees,
  useAttendanceEvidence,
  useManualAttendance,
} from '../../lib/attendance/records-queries';
import { useMe } from '../../lib/session/use-me';
import { TimeField } from '../schedule/TimeField';

// *Add attendance* (add-attendance-records spec "A manager enters a day by hand with a reason" · "Add
// attendance shows the evidence beside the form" · AD-ATT-02 · D-ATT-06 · AD-FORM-01 / 02 / 03 / 04 · design
// D10): in a `Drawer` — a full-screen sheet on the phone. *Employee* (the pickable employees of the branch,
// P1.EMP.09, never the caller), *Branch*, *Date*, *Clock in*, *Clock out* (optional), *Reason* — Phone
// unavailable or Other, Other with a note — and, beside them, that employee's visits that day (P5.ATR.07),
// loaded again whenever the employee or the date changes. A refusal (400, 409, 422, 423) shows at the top of
// the form with the entries kept; after a save the warnings of the record (late, early) are shown.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const REASON = { phone: String(ManualReason.PHONE_UNAVAILABLE), other: String(ManualReason.OTHER) };

interface Values {
  employee: string;
  branch: string;
  date: BusinessDate | null;
  clockIn: string | null;
  clockOut: string | null;
  reason: string | null;
  note: string;
}

const NOTE_MAX = 1000;

/** A label and its value on one line of the evidence panel. */
const labelled = (label: string, value: string): string => [label, value].join(': ');

export function AddAttendanceDrawer({ onClose }: Readonly<{ onClose: () => void }>) {
  const t = useTranslations('attendance');
  const tCommon = useTranslations('common.action');
  const locale = useLocale() as Locale;
  const formId = useId();
  const now = useNow();
  const today = todayMmt(now);
  const me = useMe().data;
  const access = useRecordsAccess();
  const write = useManualAttendance();
  const branches = (me?.branches_in_scope ?? []).filter((branch) => access.createsAt(branch.id));
  const [values, setValues] = useState<Values>({
    employee: '',
    branch: access.branch !== null && access.createsAt(access.branch) ? access.branch : '',
    date: today,
    clockIn: null,
    clockOut: null,
    reason: null,
    note: '',
  });
  const [dirty, setDirty] = useState(false);
  const [shown, setShown] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [warnings, setWarnings] = useState<readonly string[] | null>(null);
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setDirty(true);
  };
  const people = useAttendanceEmployees(
    values.branch === '' ? null : values.branch,
    values.date ?? today,
  );
  const evidence = useAttendanceEvidence(
    values.employee === '' ? null : values.employee,
    values.date,
  );

  const required = { code: ClientMessageCode.REQUIRED };
  const clockInAt =
    values.date === null || values.clockIn === null
      ? null
      : mmtInstant(values.date, values.clockIn);
  const clockOutAt =
    values.date === null || values.clockOut === null
      ? null
      : mmtInstant(values.date, values.clockOut);
  const problems = {
    employee: values.employee === '' ? required : undefined,
    branch: values.branch === '' ? required : undefined,
    date: values.date === null ? required : undefined,
    clockIn: values.clockIn === null ? required : undefined,
    clockOut:
      clockInAt !== null && clockOutAt !== null && clockOutAt < clockInAt
        ? { code: ErrorCode.END_BEFORE_START }
        : undefined,
    reason: values.reason === null ? { code: ErrorCode.REASON_REQUIRED } : undefined,
    note:
      values.reason === REASON.other && values.note.trim() === ''
        ? { code: ErrorCode.REASON_REQUIRED }
        : undefined,
  };
  // A message shows once Save was pressed (AD-FORM-02); the entries are kept either way.
  const errors = shown
    ? problems
    : {
        employee: undefined,
        branch: undefined,
        date: undefined,
        clockIn: undefined,
        clockOut: undefined,
        reason: undefined,
        note: undefined,
      };

  const submit = async () => {
    setShown(true);
    setAlert(null);
    if (Object.values(problems).some((problem) => problem !== undefined)) return;
    if (clockInAt === null || values.reason === null) return;
    try {
      const record = await write.mutateAsync({
        employee_id: values.employee,
        branch_id: values.branch,
        clock_in_at: clockInAt,
        ...(clockOutAt === null ? {} : { clock_out_at: clockOutAt }),
        manual_reason:
          values.reason === REASON.other ? ManualReason.OTHER : ManualReason.PHONE_UNAVAILABLE,
        ...(values.note.trim() === '' ? {} : { manual_note: values.note.trim() }),
      });
      toast.success(t('form.saved'));
      // The warnings of the record stay on screen until they are read (AD-TOAST-01 keeps the warning tone of a
      // toast for the stock warnings).
      const texts = warningTexts(record);
      if (texts.length === 0) onClose();
      else setWarnings(texts);
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };
  // The warnings a manual entry may carry (spec "Add attendance … On save it SHALL show the warnings
  // (`absent_voided`, `late`)"): late and early leave (the clock's own `attendance.warning.*` texts) and
  // `absent_voided` — the ABSENT exceptions the entry covered were voided. Others are not shown.
  const warningTexts = (record: AttendanceRecord): string[] =>
    record.warnings.flatMap(({ code, params }) => {
      const minutes = typeof params?.minutes === 'number' ? params.minutes : 0;
      if (code === 'absent_voided') return [t('warning.absent_voided')];
      return code === 'late' || code === 'early_leave' ? [t(`warning.${code}`, { minutes })] : [];
    });

  const peopleOptions = (people.data ?? [])
    .filter((person) => person.id !== me?.employee.id)
    .map((person) => ({
      value: person.id,
      label: person.display_name,
      testId: `add-employee-${person.id}`,
    }));
  const branchOptions = branches.map((branch) => ({
    value: branch.id,
    label: localized(branch, 'name', locale),
    testId: `add-branch-${branch.id}`,
  }));

  if (warnings !== null) {
    return (
      <Drawer open onOpenChange={(open) => (open ? undefined : onClose())} title={t('records.add')}>
        <div className="grid gap-4" data-testid="add-attendance-warnings">
          <p className="font-semibold">{t('form.saved')}</p>
          <ul className="grid gap-1 text-sm">
            {warnings.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <Button variant="primary" onClick={onClose} data-testid="add-attendance-done">
            {tCommon('close')}
          </Button>
        </div>
      </Drawer>
    );
  }

  return (
    <Drawer
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('records.add')}
      dirty={dirty}
      footer={
        <Button
          type="submit"
          form={formId}
          variant="primary"
          loading={write.isPending}
          data-testid="add-attendance-submit"
        >
          {tCommon('save')}
        </Button>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-6"
        data-testid="add-attendance-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {alert === null ? null : <FormAlert problem={alert} data-testid="add-attendance-alert" />}

        {access.branch === null ? (
          <div data-testid="add-field-branch">
            <ChoiceGroup
              label={t('field.branch')}
              required
              options={branchOptions}
              value={values.branch === '' ? null : values.branch}
              onChange={(next) => {
                set('branch', next);
                set('employee', '');
              }}
              error={errors.branch}
            />
          </div>
        ) : null}

        <div data-testid="add-field-employee">
          <ChoiceGroup
            label={t('field.employee')}
            required
            options={peopleOptions}
            value={values.employee === '' ? null : values.employee}
            onChange={(next) => set('employee', next)}
            error={errors.employee}
          />
        </div>

        <div data-testid="add-field-date">
          <FormField label={t('field.date')} required error={errors.date}>
            {(control) => (
              <DateInput
                {...control}
                value={values.date}
                max={today}
                onChange={(next) => set('date', next)}
              />
            )}
          </FormField>
        </div>

        <div className="grid gap-2" data-testid="add-field-clock-in">
          <FormField label={t('field.clockIn')} required error={errors.clockIn}>
            {() => (
              <TimeField
                label={t('field.clockIn')}
                value={values.clockIn}
                onChange={(next) => set('clockIn', next)}
                testId="add-clock-in"
              />
            )}
          </FormField>
        </div>

        <div className="grid gap-2" data-testid="add-field-clock-out">
          <FormField label={t('field.clockOut')} error={errors.clockOut}>
            {() => (
              <TimeField
                label={t('field.clockOut')}
                value={values.clockOut}
                onChange={(next) => set('clockOut', next)}
                testId="add-clock-out"
              />
            )}
          </FormField>
        </div>

        <div data-testid="add-field-reason">
          <ChoiceGroup
            label={t('field.reason')}
            required
            options={[
              { value: REASON.phone, label: t('form.reason.phone'), testId: 'add-reason-phone' },
              { value: REASON.other, label: t('form.reason.other'), testId: 'add-reason-other' },
            ]}
            value={values.reason}
            onChange={(next) => set('reason', next)}
            error={errors.reason}
          />
        </div>

        <div data-testid="add-field-note">
          <FormField
            label={t('field.note')}
            required={values.reason === REASON.other}
            error={errors.note}
          >
            {(control) => (
              <TextInput
                {...control}
                multiline
                maxLength={NOTE_MAX}
                value={values.note}
                onChange={(next) => set('note', next)}
              />
            )}
          </FormField>
        </div>

        <section className="grid gap-2" data-testid="add-evidence">
          <h3 className="font-semibold">{t('form.evidence')}</h3>
          {evidence.data === undefined ? null : (
            <>
              {evidence.data.visits.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid="add-evidence-empty">
                  {t('form.evidenceEmpty')}
                </p>
              ) : (
                <ul className="grid gap-1 text-sm" data-testid="add-evidence-visits">
                  {evidence.data.visits.map((visit) => (
                    <li key={visit.visit_id}>
                      {visit.finished_at === null || visit.finished_at === undefined
                        ? formatTime(visit.started_at, { locale })
                        : formatTimeRange(visit.started_at, visit.finished_at, { locale })}
                      {' · '}
                      {t(`form.evidenceRole.${visit.role}`)}
                    </li>
                  ))}
                </ul>
              )}
              {evidence.data.shifts.length === 0 ? null : (
                <p className="text-sm" data-testid="add-evidence-shifts">
                  {labelled(
                    t('form.evidenceShifts'),
                    evidence.data.shifts
                      .map((shift) => formatTimeRange(shift.starts_at, shift.ends_at, { locale }))
                      .join(' · '),
                  )}
                </p>
              )}
              {evidence.data.records.length === 0 ? null : (
                <p className="text-sm" data-testid="add-evidence-records">
                  {labelled(
                    t('form.evidenceRecords'),
                    evidence.data.records
                      .map((record) =>
                        record.clock_out_at === null || record.clock_out_at === undefined
                          ? `${formatTime(record.clock_in_at, { locale })} – ${t('my.open')}`
                          : formatTimeRange(record.clock_in_at, record.clock_out_at, { locale }),
                      )
                      .join(' · '),
                  )}
                </p>
              )}
            </>
          )}
        </section>
      </form>
    </Drawer>
  );
}
