'use client';

import { TriangleAlert } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type EmployeeDto,
  type EmployeeUpdateBody,
  ErrorCode,
  type Problem,
  localized,
  todayMmt,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  ChoiceGroup,
  DataText,
  DateInput,
  DateText,
  FormAlert,
  FormField,
  ReadOnlyFields,
  Switch,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useNow,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { holdsForEmployee } from '../../lib/employees/access';
import { activeBranchIds } from '../../lib/employees/assignments';
import {
  type ProfileValues,
  RATING_VALUES,
  profileValues,
  updateFormSchema,
} from '../../lib/employees/profile-values';
import { employeeKeys } from '../../lib/employees/employees.keys';
import type { EmployeeTabProps } from '../../lib/employees/registry';
import { useUpdateEmployee } from '../../lib/employees/writes';
import { useCan } from '../../lib/session/grants';

// The Profile tab (add-employee-management spec "The Profile tab edits the fields the caller may change and
// shows the rest as text" · AD-EMP-02 · AD-FORM-08 · AD-FORM-09 · AD-PERM-02 · AD-RT-02 · OPEN-37 · task 10.2):
// the code, the name (`BilingualInput`), the phone, the join date, the internal notes, the switch *Show on the
// website*, the specialty (Myanmar and English, ≤ 200 each) and the rating (a choice of *Not shown*, 1.0 …
// 5.0 with its help text). The members of the group the caller may change (P1.EMP.04: `employee.update` for
// everything but the rating, `employee.rating_update` for the rating — each at company scope or at a branch that
// covers one of his active branches) are inputs; the others are text, never disabled (hide, not disable). With
// neither code the whole tab is text and has no Save. Save sends only the changed members and
// `expected_updated_at`; a 409 `conflict` shows the banner with *Reload* and keeps what was typed; leaving with
// edits asks "Discard changes?". `internal_notes` is shown only when the answer has it (the self view omits it).
// The earnings choice belongs to the Pay tab of a later change; the photo to add-attachments-upload.

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';
const NOTHING = '–';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

type Form = ReturnType<typeof useAppForm<ProfileValues, EmployeeUpdateBody>>;

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-4">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

function TextField({
  form,
  name,
  label,
  maxLength,
  inputMode,
  multiline,
  message,
}: Readonly<{
  form: Form;
  name: 'employee_code' | 'phone' | 'internal_notes';
  label: string;
  maxLength: number;
  inputMode?: 'tel';
  multiline?: boolean;
  message?: (code: string) => string | undefined;
}>) {
  const field = useTextField(form, name);
  const error = fieldErrorOf(form.formState.errors, name);
  const worded = error === undefined ? undefined : message?.(error.code);
  const shown = error === undefined || worded === undefined ? error : { ...error, message: worded };
  return (
    <div data-testid={`employee-field-${name}`}>
      <FormField label={label} error={shown}>
        {(control) => (
          <TextInput
            {...control}
            {...field}
            maxLength={maxLength}
            {...(inputMode === undefined ? {} : { inputMode })}
            {...(multiline === true ? { multiline: true } : {})}
          />
        )}
      </FormField>
    </div>
  );
}

function PairField({
  form,
  member,
  label,
  required,
  maxLength,
}: Readonly<{
  form: Form;
  member: 'name' | 'public_specialty';
  label: string;
  required: boolean;
  maxLength: number;
}>) {
  const mm = useTextField(form, `${member}_mm`);
  const en = useTextField(form, `${member}_en`);
  const errors = form.formState.errors;
  return (
    <div data-testid={`employee-field-${member}`}>
      <FormField
        label={label}
        error={fieldErrorOf(errors, `${member}_mm`) ?? fieldErrorOf(errors, `${member}_en`)}
      >
        {(control) => (
          <BilingualInput
            {...control}
            required={required}
            maxLength={maxLength}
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
            testIds={{ mm: `employee-${member}-mm`, en: `employee-${member}-en` }}
          />
        )}
      </FormField>
    </div>
  );
}

/** The banner of a stale save (AD-RT-02): the input stays, Reload shows the stored employee. */
function ConflictBanner({ onReload }: Readonly<{ onReload: () => void | Promise<unknown> }>) {
  const t = useTranslations('employee.form');
  return (
    <div
      role="alert"
      data-testid="employee-conflict-banner"
      className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-warning-subtle p-3"
    >
      <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
      <p className="min-w-0 flex-1 text-sm">{t('conflict')}</p>
      <Button onClick={onReload} data-testid="employee-reload">
        {t('reload')}
      </Button>
    </div>
  );
}

function ratingText(value: string, none: string): string {
  return value === '' ? none : value;
}

function ProfileForm({
  employee,
  canUpdate,
  canRate,
}: Readonly<{ employee: EmployeeDto; canUpdate: boolean; canRate: boolean }>) {
  const t = useTranslations();
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const stored = profileValues(employee);
  const update = useUpdateEmployee(employee.id);
  const client = useQueryClient();
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const websiteLabel = useId();
  const [schema] = useState(() => updateFormSchema(stored, employee.updated_at));
  const form = useAppForm<ProfileValues, EmployeeUpdateBody>(schema, { defaultValues: stored });
  const dirty = form.formState.isDirty;
  useUnsavedChanges(dirty);
  const joinDate = form.watch('join_date');
  const website = form.watch('public_profile');
  const rating = form.watch('public_rating');
  const none = t('employee.field.ratingNone');

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    try {
      await update.mutateAsync(body);
      toast.success(t('employee.toast.saved'));
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
        return;
      }
      const { problem } = error;
      if (problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else if (problem.code === ErrorCode.ALREADY_EXISTS) {
        form.setError(
          'employee_code',
          { type: ErrorCode.ALREADY_EXISTS, message: '{}' },
          { shouldFocus: true },
        );
      } else {
        setAlert(applyProblem(form, problem));
      }
    }
  });

  // Reload after a stale save: a load that fails keeps the banner and the input, and the alert says why.
  const reloadNow = async () => {
    setAlert(null);
    try {
      await client.refetchQueries(
        { queryKey: employeeKeys.detail(employee.id) },
        { throwOnError: true },
      );
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  const codeMessage = (code: string) =>
    code === ErrorCode.ALREADY_EXISTS ? t('employee.field.codeTaken') : undefined;
  const text = (value: string | null) => (value === null || value === '' ? NOTHING : value);
  const websiteText = website ? t('branch.list.shown') : t('branch.list.hidden');

  return (
    <form
      noValidate
      className="grid gap-8"
      data-testid="employee-profile-form"
      onSubmit={(event) => void submit(event)}
    >
      {conflict ? <ConflictBanner onReload={reloadNow} /> : null}
      {alert === null ? null : <FormAlert problem={alert} />}

      <Section title={t('employee.tab.profile')}>
        {canUpdate ? (
          <>
            <TextField
              form={form}
              name="employee_code"
              label={t('employee.field.code')}
              maxLength={100}
              message={codeMessage}
            />
            <PairField
              form={form}
              member="name"
              label={t('employee.field.name')}
              required
              maxLength={255}
            />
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
            {employee.internal_notes === undefined ? null : (
              <TextField
                form={form}
                name="internal_notes"
                label={t('employee.field.notes')}
                maxLength={1000}
                multiline
              />
            )}
          </>
        ) : (
          <div data-testid="employee-profile-text">
            <ReadOnlyFields
              fields={[
                { label: t('employee.field.code'), value: employee.employee_code },
                { label: t('employee.field.name'), value: localized(employee, 'name', locale) },
                { label: t('employee.field.phone'), value: text(employee.phone) },
                {
                  label: t('employee.field.joinDate'),
                  value:
                    employee.join_date === null ? NOTHING : <DateText value={employee.join_date} />,
                },
                ...(employee.internal_notes === undefined
                  ? []
                  : [{ label: t('employee.field.notes'), value: text(employee.internal_notes) }]),
              ]}
            />
          </div>
        )}
      </Section>

      <Section title={t('employee.field.showOnWebsite')}>
        {canUpdate ? (
          <>
            <div className="flex items-center gap-3" data-testid="employee-field-public_profile">
              <Switch
                checked={website}
                onChange={(next) =>
                  form.setValue('public_profile', next, { shouldDirty: true, shouldValidate: true })
                }
                aria-labelledby={websiteLabel}
                data-testid="employee-public-profile"
              />
              <span id={websiteLabel}>{t('employee.field.showOnWebsite')}</span>
            </div>
            <PairField
              form={form}
              member="public_specialty"
              label={t('employee.field.specialty')}
              required={false}
              maxLength={200}
            />
          </>
        ) : (
          <ReadOnlyFields
            fields={[
              { label: t('employee.field.showOnWebsite'), value: websiteText },
              {
                label: t('employee.field.specialty'),
                value: (
                  <DataText>
                    {text(
                      localized(
                        {
                          specialty_mm: employee.public_specialty_mm,
                          specialty_en: employee.public_specialty_en,
                        },
                        'specialty',
                        locale,
                      ),
                    )}
                  </DataText>
                ),
              },
            ]}
          />
        )}
        {canRate ? (
          <div className="grid gap-1.5" data-testid="employee-field-public_rating">
            <ChoiceGroup
              label={t('employee.field.rating')}
              options={RATING_VALUES.map((value) => ({
                value,
                label: ratingText(value, none),
                testId: `employee-rating-${value === '' ? 'none' : value}`,
              }))}
              value={rating}
              onChange={(next) =>
                form.setValue('public_rating', next, { shouldDirty: true, shouldValidate: true })
              }
              data-testid="employee-rating"
            />
            <p className="text-sm text-muted-foreground">{t('employee.field.ratingHelp')}</p>
          </div>
        ) : (
          <div data-testid="employee-field-public_rating">
            <ReadOnlyFields
              fields={[
                {
                  label: t('employee.field.rating'),
                  value: ratingText(stored.public_rating, none),
                },
              ]}
            />
            <p className="mt-2 text-sm text-muted-foreground">{t('employee.field.ratingHelp')}</p>
          </div>
        )}
      </Section>

      <div className={ACTION_BAR}>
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

export function ProfileTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('employee');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const can = useCan();
  const today = todayMmt(useNow());
  const active = activeBranchIds(employee.branches, today);
  const canUpdate = holdsForEmployee(can, 'employee.update', active);
  const canRate = holdsForEmployee(can, 'employee.rating_update', active);
  if (!canUpdate && !canRate) {
    return (
      <div data-testid="employee-profile-readonly">
        <ReadOnlyFields
          fields={[
            { label: t('field.code'), value: employee.employee_code },
            { label: t('field.name'), value: localized(employee, 'name', locale) },
            { label: t('field.phone'), value: employee.phone ?? NOTHING },
            {
              label: t('field.joinDate'),
              value:
                employee.join_date === null ? NOTHING : <DateText value={employee.join_date} />,
            },
            ...(employee.internal_notes === undefined
              ? []
              : [{ label: t('field.notes'), value: employee.internal_notes ?? NOTHING }]),
            {
              label: t('field.rating'),
              value:
                employee.public_rating === null
                  ? t('field.ratingNone')
                  : employee.public_rating.toFixed(1),
            },
          ]}
        />
      </div>
    );
  }
  return (
    <ProfileForm
      key={employee.updated_at}
      employee={employee}
      canUpdate={canUpdate}
      canRate={canRate}
    />
  );
}
