'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  ClientMessageCode,
  ErrorCode,
  type Leave,
  type LeaveCreateBody,
  LeaveLimits,
  type LeaveUpdateBody,
  type Problem,
  leaveEarliestStart,
  localized,
  todayMmt,
} from '@point/shared';
import {
  ALL_BRANCHES,
  Button,
  ChoiceGroup,
  DateInput,
  Drawer,
  FormAlert,
  FormField,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useNow,
  useTextField,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type LeaveFormValues,
  PORTION,
  createFormSchema,
  emptyLeaveValues,
  leaveValues,
  updateFormSchema,
} from '../../lib/leave/form-values';
import { useLeaveText } from '../../lib/leave/format';
import {
  useActiveLeaveTypes,
  useLeaveEmployees,
  useRequestLeave,
  useUpdateLeave,
} from '../../lib/leave/queries';
import { useBranch } from '../../lib/session/branch';

// The leave request form (add-leave-requests spec "My leave and the request form" · AD-LV-01 · AD-FORM-01 /
// 02 / 03 / 04 / 09 / 14 / 15 · AD-RT-02 · owner LR5 · design D10): in a `Drawer` — a full-screen sheet on
// the phone. *Employee* (a request for someone only — the pickable employees of the branch in the context),
// *Type* (the ACTIVE types), *Start date* / *End date* (opening on today, the first no earlier than today
// − 7 days), *Day portion* (the two halves are disabled unless the dates are equal and carry the cut-off of
// the company setting), *Reason*; the notice "Pending leave already blocks bookings." above the button.
// Validated with the API's own schema; the server's `errors[]` under their fields, `leave_overlap` /
// `half_day_single_date` / `payroll_finalized` / `employee_inactive` / `not_found` in an alert at the top
// with the input kept; an edit sends the changed members and `expected_updated_at`, and a 409 `conflict`
// offers Reload.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

export interface LeaveRequestFormProps {
  /** The leave being edited; absent for a new request. */
  readonly leave?: Leave;
  /** A request for someone else (`leave.create`): the *Employee* picker. */
  readonly onBehalf?: boolean;
  readonly onClose: () => void;
  /** Loads the leave again after a 409 `conflict`; answers the stored leave. */
  readonly onReload?: () => Promise<Leave | undefined>;
}

export function LeaveRequestForm(props: LeaveRequestFormProps) {
  const t = useTranslations('leave');
  // After Reload the form starts again from the stored leave (AD-RT-02).
  const [leave, setLeave] = useState(props.leave);
  return (
    <LeaveForm
      key={leave?.updated_at ?? 'new'}
      {...props}
      leave={leave}
      title={leave === undefined ? t('list.request') : t('form.titleEdit')}
      onReload={async () => {
        const next = await props.onReload?.();
        setLeave(next);
        return next;
      }}
    />
  );
}

function LeaveForm({
  leave: stored,
  onBehalf = false,
  onClose,
  onReload,
  title,
}: LeaveRequestFormProps & { readonly title: string }) {
  const t = useTranslations('leave');
  const tCommon = useTranslations('common.action');
  const tReload = useTranslations('settings.company');
  const locale = useLocale() as Locale;
  const formId = useId();
  const now = useNow();
  const today = todayMmt(now);
  const text = useLeaveText();
  const { branchId } = useBranch();
  const earliest = leaveEarliestStart(today);
  const initial = stored === undefined ? emptyLeaveValues() : leaveValues(stored);
  const form = useAppForm<LeaveFormValues, LeaveCreateBody | LeaveUpdateBody>(
    stored === undefined
      ? createFormSchema(onBehalf)
      : updateFormSchema(initial, stored.updated_at),
    { defaultValues: initial },
  );
  const request = useRequestLeave();
  const update = useUpdateLeave(stored?.id ?? '');
  const types = useActiveLeaveTypes();
  const people = useLeaveEmployees(
    branchId === ALL_BRANCHES ? null : branchId,
    today,
    onBehalf && stored === undefined,
  );
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);

  const employee = useTextField(form, 'employee_id');
  const type = useTextField(form, 'leave_type_id');
  const start = useTextField(form, 'start_date');
  const end = useTextField(form, 'end_date');
  const portion = useTextField(form, 'day_portion');
  const reason = useTextField(form, 'reason');
  const errors = form.formState.errors;
  // A choice or date left empty reads "required"; the schema's `invalid_type` would say "wrong type".
  const errorOf = (name: keyof LeaveFormValues, value: string) => {
    const error = fieldErrorOf(errors, name);
    return error?.code === 'invalid_type' && value === ''
      ? { code: ClientMessageCode.REQUIRED }
      : error;
  };

  const portionValue = portion.value;
  const singleDate = start.value === '' || end.value === '' || start.value === end.value;
  // Half days are for a single date (D-LV-05): two dates take the whole day back.
  const { setValue } = form;
  useEffect(() => {
    if (!singleDate && portionValue !== PORTION.FULL) {
      setValue('day_portion', PORTION.FULL, { shouldDirty: true });
    }
  }, [singleDate, portionValue, setValue]);

  const earliestStart = stored !== undefined && stored.start_date < earliest ? stored.start_date : earliest;

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    try {
      if ('expected_updated_at' in body) {
        // Nothing changed: no request, so `updated_at` does not move for nothing.
        if (Object.keys(body).length === 1) {
          onClose();
          return;
        }
        await update.mutateAsync(body);
      } else {
        await request.mutateAsync(body);
        toast.success(t('toast.requested'));
      }
      onClose();
    } catch (error) {
      const problem = refusalOf(error);
      if (problem.code === ErrorCode.CONFLICT) setConflict(true);
      else setAlert(error instanceof ApiProblem ? applyProblem(form, error.problem) : NO_ANSWER);
    }
  });

  const reload = async () => {
    setAlert(null);
    try {
      await onReload?.();
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  const typeOptions = (types.data ?? []).map((item) => ({
    value: item.id,
    label: localized(item, 'name', locale),
    testId: `leave-type-${item.id}`,
  }));
  const peopleOptions = (people.data ?? []).map((item) => ({
    value: item.id,
    label: item.display_name,
    testId: `leave-employee-${item.id}`,
  }));
  // The type of an edited leave may be INACTIVE now: it stays choosable (spec: an edit keeps an INACTIVE type).
  if (stored !== undefined && !typeOptions.some((option) => option.value === stored.leave_type_id)) {
    typeOptions.unshift({
      value: stored.leave_type_id,
      label: text.typeName(stored),
      testId: `leave-type-${stored.leave_type_id}`,
    });
  }

  return (
    <Drawer
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={title}
      dirty={form.formState.isDirty}
      footer={
        <>
          <Button onClick={onClose} data-testid="leave-cancel">
            {tCommon('cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={form.formState.isSubmitting}
            data-testid="leave-submit"
          >
            {stored === undefined ? t('form.submit') : tCommon('save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-6"
        data-testid="leave-form"
        onSubmit={(event) => void submit(event)}
      >
        {conflict ? (
          <div className="flex flex-wrap items-center gap-3" data-testid="leave-conflict">
            <FormAlert problem={{ code: ErrorCode.CONFLICT, request_id: '' }} />
            <Button onClick={reload} data-testid="leave-reload">
              {tReload('reload')}
            </Button>
          </div>
        ) : null}
        {alert === null ? null : <FormAlert problem={alert} data-testid="leave-alert" />}

        {onBehalf && stored === undefined ? (
          <div data-testid="leave-field-employee_id">
            <ChoiceGroup
              label={t('field.employee')}
              required
              options={peopleOptions}
              value={employee.value === '' ? null : employee.value}
              onChange={employee.onChange}
              error={errorOf('employee_id', employee.value)}
            />
          </div>
        ) : null}

        <div data-testid="leave-field-leave_type_id">
          <ChoiceGroup
            label={t('field.type')}
            required
            options={typeOptions}
            value={type.value === '' ? null : type.value}
            onChange={type.onChange}
            error={errorOf('leave_type_id', type.value)}
          />
        </div>

        <div data-testid="leave-field-start_date">
          <FormField
            label={t('field.startDate')}
            required
            error={errorOf('start_date', start.value)}
          >
            {(control) => (
              <DateInput
                {...control}
                value={start.value === '' ? null : start.value}
                min={earliestStart}
                onChange={(next) => {
                  start.onChange(next ?? '');
                  // Opens the end on the same day, so a one-day leave is two taps (AD-FORM-15).
                  if (next !== null && (end.value === '' || end.value < next)) end.onChange(next);
                }}
              />
            )}
          </FormField>
        </div>

        <div data-testid="leave-field-end_date">
          <FormField label={t('field.endDate')} required error={errorOf('end_date', end.value)}>
            {(control) => (
              <DateInput
                {...control}
                value={end.value === '' ? null : end.value}
                min={start.value === '' ? earliestStart : start.value}
                onChange={(next) => end.onChange(next ?? '')}
              />
            )}
          </FormField>
        </div>

        <div className="grid gap-1" data-testid="leave-field-day_portion">
          <ChoiceGroup
            label={t('field.portion')}
            required
            options={[
              { value: PORTION.FULL, label: t('portion.full'), testId: 'leave-portion-full' },
              {
                value: PORTION.MORNING,
                label: text.portion(Number(PORTION.MORNING)),
                testId: 'leave-portion-morning',
                disabled: !singleDate,
              },
              {
                value: PORTION.AFTERNOON,
                label: text.portion(Number(PORTION.AFTERNOON)),
                testId: 'leave-portion-afternoon',
                disabled: !singleDate,
              },
            ]}
            value={portion.value}
            onChange={portion.onChange}
            error={errorOf('day_portion', portion.value)}
          />
          {singleDate ? null : (
            <p className="text-sm text-muted-foreground" data-testid="leave-portion-hint">
              {t('portion.halfDayHint')}
            </p>
          )}
        </div>

        <div data-testid="leave-field-reason">
          <FormField label={t('field.reason')} error={errorOf('reason', reason.value)}>
            {(control) => (
              <TextInput
                {...control}
                multiline
                maxLength={LeaveLimits.REASON_MAX}
                value={reason.value}
                onChange={reason.onChange}
                onBlur={reason.onBlur}
                ref={reason.ref}
              />
            )}
          </FormField>
        </div>

        <p className="text-sm" data-testid="leave-blocks-bookings">
          {t('form.blocksBookings')}
        </p>
      </form>
    </Drawer>
  );
}
