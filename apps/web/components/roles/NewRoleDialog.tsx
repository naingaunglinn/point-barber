'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import {
  ErrorCode,
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  type Problem,
  type RoleCreateBody,
  type RoleDto,
} from '@point/shared';
import {
  Button,
  Dialog,
  FormAlert,
  FormField,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { type NewRoleValues, emptyNewRoleValues, newRoleSchema } from '../../lib/roles/form-values';
import { useCreateRole } from '../../lib/roles/queries';

// The *New role* dialog (add-role-permission-matrix spec "A new role and an archive are asked for in dialogs" ·
// AD-FORM-01 / 06 · P1.RL.02 · design D9 · task 7.4 / 7.5): Name (Myanmar, required, ≤ 100), Name (English, ≤ 100) and
// Description (≤ 1,000), no permission boxes. *Create* sends `POST /v1/roles` with an empty set, shows the toast and
// hands the new role to the screen, which opens its editor. Validated with the API's schema; the server's `errors[]`
// go under their fields, a 409 `already_exists` under the Myanmar name as `role.field.nameTaken`. Closing with edits
// asks "Discard changes?".

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export interface NewRoleDialogProps {
  readonly onClose: () => void;
  /** The role the API created: the screen opens its editor. */
  readonly onCreated: (role: RoleDto) => void;
}

function Field({
  form,
  name,
  label,
  required = false,
  multiline = false,
  maxLength,
  lang,
}: Readonly<{
  form: ReturnType<typeof useAppForm<NewRoleValues, RoleCreateBody>>;
  name: keyof NewRoleValues;
  label: string;
  required?: boolean;
  multiline?: boolean;
  maxLength: number;
  lang?: 'my' | 'en';
}>) {
  const t = useTranslations('role.field');
  const field = useTextField(form, name);
  const error = fieldErrorOf(form.formState.errors, name);
  return (
    <div data-testid={`role-field-${name}`}>
      <FormField
        label={label}
        required={required}
        error={
          error?.code === ErrorCode.ALREADY_EXISTS ? { ...error, message: t('nameTaken') } : error
        }
      >
        {(control) => (
          <TextInput
            {...control}
            {...field}
            multiline={multiline}
            maxLength={maxLength}
            {...(lang === undefined ? {} : { lang })}
            data-testid={`role-${name}`}
          />
        )}
      </FormField>
    </div>
  );
}

export function NewRoleDialog({ onClose, onCreated }: NewRoleDialogProps) {
  const t = useTranslations();
  const formId = useId();
  const form = useAppForm<NewRoleValues, RoleCreateBody>(newRoleSchema, {
    defaultValues: emptyNewRoleValues(),
  });
  const create = useCreateRole();
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [asking, setAsking] = useState(false);
  const dirty = form.formState.isDirty;

  useEffect(() => {
    if (!dirty) return undefined;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty]);

  const close = () => (dirty ? setAsking(true) : onClose());

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    try {
      const role = await create.mutateAsync(body);
      toast.success(t('roles.toast.created'));
      onCreated(role);
    } catch (error) {
      const problem = error instanceof ApiProblem ? error.problem : NO_ANSWER;
      if (problem.code === ErrorCode.ALREADY_EXISTS) {
        form.setError('name_mm', { type: ErrorCode.ALREADY_EXISTS }, { shouldFocus: true });
      } else {
        setAlert(error instanceof ApiProblem ? applyProblem(form, error.problem) : NO_ANSWER);
      }
    }
  });

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : close())} title={t('roles.list.new')}>
      <form
        id={formId}
        noValidate
        className="grid gap-6"
        data-testid="role-new-form"
        onSubmit={(event) => void submit(event)}
      >
        {alert === null ? null : <FormAlert problem={alert} data-testid="role-new-alert" />}
        <Field
          form={form}
          name="name_mm"
          label={t('role.field.nameMm')}
          required
          maxLength={ROLE_NAME_MAX}
          lang="my"
        />
        <Field
          form={form}
          name="name_en"
          label={t('role.field.nameEn')}
          maxLength={ROLE_NAME_MAX}
          lang="en"
        />
        <Field
          form={form}
          name="description_mm"
          label={t('role.field.description')}
          multiline
          maxLength={ROLE_DESCRIPTION_MAX}
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button onClick={close} data-testid="role-new-cancel">
            {t('common.action.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={form.formState.isSubmitting}
            data-testid="role-new-create"
          >
            {t('roles.action.create')}
          </Button>
        </div>
        <Dialog
          open={asking}
          onOpenChange={setAsking}
          role="alertdialog"
          title={t('common.form.discard.title')}
          footer={
            <>
              <Button onClick={() => setAsking(false)}>{t('common.action.keepEditing')}</Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setAsking(false);
                  onClose();
                }}
              >
                {t('common.action.discard')}
              </Button>
            </>
          }
        />
      </form>
    </Dialog>
  );
}
