'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type BranchSummary,
  type EmployeeCreateBody,
  type EmployeeDto,
  BranchStatus,
  ErrorCode,
  type Problem,
  localized,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  CheckboxGroup,
  DateInput,
  FormAlert,
  FormField,
  Switch,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';
import type { z } from 'zod';

import { ApiProblem } from '../../lib/api/client';
import { NO_BRANCH_ID } from '../../lib/employees/access';
import {
  type EmployeeFormValues,
  createFormSchema,
  emptyEmployeeValues,
} from '../../lib/employees/form-values';
import { useBranches } from '../../lib/branches/queries';
import { screenProblem } from '../../lib/pos/problem';
import { useCan } from '../../lib/session/grants';
import { EmployeeSection } from './EmployeeSection';

// The new-employee form (add-employee-management spec "The new-employee form creates the person and sends the
// invite" · AD-FORM-01 … 05 · AD-FORM-09 · AD-FORM-13 · AD-TOAST-01 · D-AUTH-03 · task 9.5): three titled sections
// — Employee (code with its help text, name in `BilingualInput`, phone, join date, notes), Login (e-mail
// required, the switch *Send the invite now* on by default) and Branches (check boxes of the active branches
// the caller's `employee.create` grant covers; none ticked is allowed only for a company-scope holder, a
// branch-scope holder starts with her one branch ticked and unticking it shows `employee.field.branchRequired`).
// The API's own Zod schema validates on blur and on Save; a 409 `already_exists` puts its message under the
// field its `context.field` names (`employee.field.emailTaken` · `employee.field.codeTaken`); Zawgyi typed into
// a Myanmar field is converted to Unicode by the shared inputs (`common.zawgyi.converted`). A saved form shows
// the toast `employee.toast.created` and the page of the new employee opens. Leaving with edits asks "Discard
// changes?" through the shared guard. The roles section arrives with add-role-permission-matrix.

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

type Form = ReturnType<typeof useAppForm<EmployeeFormValues, EmployeeCreateBody>>;

function TextField({
  form,
  name,
  label,
  required = false,
  helper,
  maxLength,
  type,
  inputMode,
  multiline,
  message,
}: Readonly<{
  form: Form;
  name: 'email' | 'employee_code' | 'phone' | 'internal_notes';
  label: string;
  required?: boolean;
  helper?: string;
  maxLength?: number;
  type?: 'text' | 'email';
  inputMode?: 'text' | 'email' | 'tel';
  multiline?: boolean;
  message?: (code: string) => string | undefined;
}>) {
  const field = useTextField(form, name);
  const error = fieldErrorOf(form.formState.errors, name);
  const worded = error === undefined ? undefined : message?.(error.code);
  const shown = error === undefined || worded === undefined ? error : { ...error, message: worded };
  return (
    <div data-testid={`employee-field-${name}`}>
      <FormField
        label={label}
        required={required}
        {...(helper === undefined ? {} : { helper })}
        error={shown}
      >
        {(control) => (
          <TextInput
            {...control}
            {...field}
            {...(maxLength === undefined ? {} : { maxLength })}
            {...(type === undefined ? {} : { type })}
            {...(inputMode === undefined ? {} : { inputMode })}
            {...(multiline === true ? { multiline: true } : {})}
          />
        )}
      </FormField>
    </div>
  );
}

function NameField({ form, label }: Readonly<{ form: Form; label: string }>) {
  const mm = useTextField(form, 'name_mm');
  const en = useTextField(form, 'name_en');
  const errors = form.formState.errors;
  return (
    <div data-testid="employee-field-name_mm">
      <FormField
        label={label}
        error={fieldErrorOf(errors, 'name_mm') ?? fieldErrorOf(errors, 'name_en')}
      >
        {(control) => (
          <BilingualInput
            {...control}
            required
            maxLength={255}
            value={{ mm: mm.value, en: en.value === '' ? null : en.value }}
            onChange={(next) => {
              mm.onChange(next.mm);
              en.onChange(next.en ?? '');
            }}
            onBlur={(event) => {
              mm.onBlur(event);
              en.onBlur(event);
            }}
            ref={mm.ref}
            enRef={en.ref}
            testIds={{ mm: 'employee-name-mm', en: 'employee-name-en' }}
          />
        )}
      </FormField>
    </div>
  );
}

export interface EmployeeFormProps {
  readonly save: (body: EmployeeCreateBody) => Promise<EmployeeDto>;
  readonly onSaved: (employee: EmployeeDto) => void;
  readonly onCancel: () => void;
}

/** The branches the caller may give a new employee: the ACTIVE ones her `employee.create` grant covers. */
function useOfferedBranches(): { branches: readonly BranchSummary[]; companyScope: boolean } {
  const can = useCan();
  const all = useBranches().data ?? [];
  return {
    branches: all.filter(
      (branch) =>
        branch.status === BranchStatus.ACTIVE && can('employee.create', { branchId: branch.id }),
    ),
    companyScope: can('employee.create', { branchId: NO_BRANCH_ID }),
  };
}

export function EmployeeForm({ save, onSaved, onCancel }: EmployeeFormProps) {
  const t = useTranslations();
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const { branches, companyScope } = useOfferedBranches();
  const [alert, setAlert] = useState<Refusal | null>(null);
  const inviteLabel = useId();
  const schema = useMemo<z.ZodType<EmployeeCreateBody, EmployeeFormValues>>(
    () => createFormSchema(!companyScope),
    [companyScope],
  );
  const form = useAppForm<EmployeeFormValues, EmployeeCreateBody>(schema, {
    defaultValues: emptyEmployeeValues(),
  });
  const dirty = form.formState.isDirty;
  useUnsavedChanges(dirty);

  // A branch-scope holder with one branch starts with it ticked (the scenario "A manager's branches"): once,
  // when the branches are loaded, and as the form's own start, so the untouched form is not "dirty".
  const only = !companyScope && branches.length === 1 ? branches[0] : undefined;
  const started = useRef(false);
  useEffect(() => {
    if (only === undefined || started.current) return;
    started.current = true;
    form.reset({ ...form.getValues(), branch_ids: [only.id] });
  }, [only, form]);

  const ticked = form.watch('branch_ids');
  const invite = form.watch('send_invite');
  const joinDate = form.watch('join_date');

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    try {
      const saved = await save(body);
      toast.success(t('employee.toast.created'));
      onSaved(saved);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
        return;
      }
      const { problem } = error;
      const field = screenProblem(error).context?.field;
      if (
        problem.code === ErrorCode.ALREADY_EXISTS &&
        (field === 'email' || field === 'employee_code')
      ) {
        form.setError(
          field,
          { type: ErrorCode.ALREADY_EXISTS, message: '{}' },
          { shouldFocus: true },
        );
      } else {
        setAlert(applyProblem(form, problem));
      }
    }
  });

  const taken = (name: 'email' | 'employee_code') => (code: string) =>
    code === ErrorCode.ALREADY_EXISTS
      ? t(name === 'email' ? 'employee.field.emailTaken' : 'employee.field.codeTaken')
      : undefined;
  const branchError = fieldErrorOf(form.formState.errors, 'branch_ids');

  return (
    <form
      noValidate
      className="grid gap-8"
      data-testid="employee-form"
      onSubmit={(event) => void submit(event)}
    >
      {alert === null ? null : <FormAlert problem={alert} />}

      <EmployeeSection title={t('employee.form.section.employee')}>
        <TextField
          form={form}
          name="employee_code"
          label={t('employee.field.code')}
          helper={t('employee.field.codeHelp')}
          maxLength={100}
          message={taken('employee_code')}
        />
        <NameField form={form} label={t('employee.field.name')} />
        <TextField
          form={form}
          name="phone"
          label={t('employee.field.phone')}
          maxLength={50}
          inputMode="tel"
        />
        <div data-testid="employee-field-join_date">
          <FormField
            label={t('employee.field.joinDate')}
            error={fieldErrorOf(form.formState.errors, 'join_date')}
          >
            {(control) => (
              <DateInput
                {...control}
                value={joinDate === '' ? null : joinDate}
                onChange={(next) =>
                  form.setValue('join_date', next ?? '', {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              />
            )}
          </FormField>
        </div>
        <TextField
          form={form}
          name="internal_notes"
          label={t('employee.field.notes')}
          maxLength={1000}
          multiline
        />
      </EmployeeSection>

      <EmployeeSection title={t('employee.form.section.login')}>
        <TextField
          form={form}
          name="email"
          label={t('employee.field.email')}
          required
          maxLength={255}
          type="email"
          inputMode="email"
          message={taken('email')}
        />
        <div className="flex items-center gap-3" data-testid="employee-field-send_invite">
          <Switch
            checked={invite}
            onChange={(next) =>
              form.setValue('send_invite', next, { shouldDirty: true, shouldValidate: true })
            }
            aria-labelledby={inviteLabel}
            data-testid="employee-send-invite"
          />
          <span id={inviteLabel}>{t('employee.field.sendInvite')}</span>
        </div>
      </EmployeeSection>

      <EmployeeSection title={t('employee.form.section.branches')}>
        <div data-testid="employee-field-branch_ids">
          <CheckboxGroup
            aria-label={t('employee.form.section.branches')}
            options={branches.map((branch) => ({
              value: branch.id,
              label: localized(branch, 'name', locale),
              testId: `employee-branch-${branch.code}`,
            }))}
            values={ticked}
            onChange={(next) =>
              form.setValue('branch_ids', [...next], { shouldDirty: true, shouldValidate: true })
            }
            {...(branchError === undefined
              ? {}
              : { error: { ...branchError, message: t('employee.field.branchRequired') } })}
          />
        </div>
      </EmployeeSection>

      <div className={ACTION_BAR}>
        <Button onClick={onCancel} data-testid="employee-cancel">
          {t('common.action.cancel')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="employee-save"
        >
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  );
}
