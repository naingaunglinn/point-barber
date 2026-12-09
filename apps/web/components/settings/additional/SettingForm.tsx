'use client';

import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import type { Mmk, Problem, SettingKey, SettingView } from '@point/shared';
import { settingEntry } from '@point/shared';
import {
  BilingualInput,
  Button,
  ChoiceGroup,
  ConfirmDialog,
  FormAlert,
  FormField,
  MoneyInput,
  Switch,
  TextInput,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useFormat,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../../lib/api/client';
import { screenProblem } from '../../../lib/pos/problem';
import { useSaveSetting } from '../../../lib/settings/queries';
import { stockKeys } from '../../../lib/stock/stock.keys';
import { RefChoiceControl } from './RefChoiceControl';
import {
  type DraftValue,
  type Translate,
  choicesOf,
  controlOf,
  draftOf,
  formatSettingValue,
  rowSchemaOf,
  unitKeyOf,
} from './setting-values';

// One editable value of Additional settings — the company value of a row, or one branch's override in
// the overrides drawer (AD-SET-01 · AD-SET-02 · AD-SET-03 · AD-FORM-02 – 04 · AD-TOAST-01 · owner SS3 = C ·
// design D10 · tasks 5.5, 5.6, 5.9): the control of the key's type, the API's value schema on blur and on
// Save (a refused value is not sent), the server's field errors on the field and any other refusal
// inline, a success toast. A key with an impact note asks first: the confirm step names the typed value
// and the note, and Cancel sends nothing; any other key saves at once (AD-CONF-01). A Save that gets no
// answer (no network) shows the error inline too, and the confirm step closes (CG-ERR-01).

const DIGITS = 'numeric';

export interface SettingFormProps {
  readonly settingKey: SettingKey;
  readonly view: SettingView;
  /** A branch override; absent = the company value. */
  readonly branchId?: string;
  /** Translated label of the field ("Home-service transport fee", or the branch's name in the drawer). */
  readonly label: string;
  readonly helper?: string;
  readonly testId: string;
}

export function SettingForm({
  settingKey,
  view,
  branchId,
  label,
  helper,
  testId,
}: SettingFormProps) {
  const tSettings = useTranslations('settings');
  const t = useTranslations() as unknown as Translate;
  const format = useFormat('SettingForm');
  const entry = settingEntry(settingKey);
  const kind = controlOf(settingKey);
  const form = useAppForm(rowSchemaOf(settingKey), {
    defaultValues: { value: draftOf(settingKey, view.effective) },
  });
  // An edited row makes a link, Back or the tab ask first (add-unsaved-changes-guard · AD-FORM-08).
  useUnsavedChanges(form.formState.isDirty);
  const save = useSaveSetting();
  const client = useQueryClient();
  const [pending, setPending] = useState<{ readonly value: unknown } | undefined>();
  const [alert, setAlert] = useState<Pick<Problem, 'code' | 'request_id'> | null>(null);

  const draft = form.watch('value') as DraftValue;
  const error =
    fieldErrorOf(form.formState.errors, 'value') ??
    fieldErrorOf(form.formState.errors, 'value.mm') ??
    fieldErrorOf(form.formState.errors, 'value.en');
  // An emptied money or number field holds no value at all, so the schema reports it as missing
  // (`error.required`), not as a wrong format.
  const set = (next: DraftValue) => {
    form.setValue('value', next === null || next === '' ? undefined : next, {
      shouldDirty: true,
      shouldValidate: form.formState.errors.value !== undefined,
    });
  };
  const validate = () => void form.trigger('value');

  const commit = async (value: unknown) => {
    setAlert(null);
    try {
      await save.mutateAsync({
        key: settingKey,
        value,
        ...(branchId === undefined ? {} : { branchId }),
      });
      toast.success(tSettings('toast.saved'));
    } catch (failure) {
      // A chosen reason that was turned off meanwhile (`reason_inactive`): the choices load again.
      if (kind === 'ref') void client.invalidateQueries({ queryKey: stockKeys.reasonsAll });
      setAlert(
        failure instanceof ApiProblem
          ? applyProblem(form, failure.problem)
          : screenProblem(failure),
      );
      // The refused reason is gone from the choices, and the row keeps the saved value (settings spec
      // "A reason disabled meanwhile"): the draft goes back to it (and the form is clean again), the message stays under the control.
      if (
        kind === 'ref' &&
        failure instanceof ApiProblem &&
        (failure.problem.errors ?? []).some((item) => item.code === 'reason_inactive')
      ) {
        form.resetField('value', {
          defaultValue: draftOf(settingKey, view.effective),
          keepError: true,
        });
      }
    }
  };
  const submit = form.handleSubmit(async ({ value }) => {
    if (entry.impact_key === null) await commit(value);
    else setPending({ value });
  });

  const required = kind !== 'text';
  const control = () => {
    switch (kind) {
      case 'money':
        return (
          <FormField label={label} required={required} helper={helper} error={error}>
            {(field) => (
              <MoneyInput
                {...field}
                value={(draft as Mmk | undefined) ?? null}
                onChange={set}
                onBlur={validate}
              />
            )}
          </FormField>
        );
      case 'number': {
        const unit = unitKeyOf(settingKey);
        return (
          <FormField label={label} required={required} helper={helper} error={error}>
            {(field) => (
              <div className="flex items-center gap-2">
                <div className="w-32">
                  <TextInput
                    {...field}
                    inputMode={DIGITS}
                    value={(draft as string | undefined) ?? ''}
                    onChange={set}
                    onBlur={validate}
                    data-testid={`${testId}-input`}
                  />
                </div>
                {unit === undefined ? null : <span className="text-sm">{t(unit)}</span>}
              </div>
            )}
          </FormField>
        );
      }
      case 'switch':
        return (
          <FormField label={label} helper={helper} error={error}>
            {(field) => (
              <Switch
                id={field.id}
                aria-labelledby={`${field.id}-label`}
                {...(field['aria-describedby'] === undefined
                  ? {}
                  : { 'aria-describedby': field['aria-describedby'] })}
                checked={draft === true}
                onChange={set}
                data-testid={`${testId}-switch`}
              />
            )}
          </FormField>
        );
      case 'choice':
        return (
          <div className="flex flex-col gap-1.5">
            <ChoiceGroup
              label={label}
              required
              options={choicesOf(settingKey).map((choice) => ({
                value: String(choice),
                label: t(`settings.choice.${settingKey}.${String(choice)}`),
                testId: `${testId}-choice-${String(choice)}`,
              }))}
              value={draft as string | null}
              onChange={set}
              {...(error === undefined ? {} : { error })}
              data-testid={`${testId}-choices`}
            />
            {helper === undefined ? null : (
              <p className="text-sm text-muted-foreground">{helper}</p>
            )}
          </div>
        );
      case 'ref':
        return (
          <RefChoiceControl
            label={label}
            helper={helper}
            value={draft as string | null}
            onChange={set}
            error={error}
            testId={testId}
          />
        );
      case 'text':
        return (
          <FormField label={label} helper={helper} error={error}>
            {(field) => (
              <BilingualInput
                {...field}
                value={draft as { mm: string; en: string | null }}
                onChange={set}
                onBlur={validate}
                maxLength={200}
                required={false}
                hint={tSettings('thank_you.helper')}
              />
            )}
          </FormField>
        );
      case 'none':
        return null;
    }
  };

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      data-testid={testId}
      onSubmit={(event) => void submit(event)}
    >
      {alert === null ? null : <FormAlert problem={alert} />}
      {control()}
      <div>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting || save.isPending}
          data-testid={`${testId}-save`}
        >
          {tSettings('action.save')}
        </Button>
      </div>
      {entry.impact_key === null ? null : (
        <ConfirmDialog
          open={pending !== undefined}
          title={tSettings('impact.title', {
            value:
              pending === undefined
                ? ''
                : formatSettingValue(settingKey, pending.value, { t, ...format }),
          })}
          consequence={t(entry.impact_key)}
          confirmLabel={tSettings('action.save')}
          onConfirm={async () => {
            try {
              if (pending !== undefined) await commit(pending.value);
            } finally {
              setPending(undefined);
            }
          }}
          onCancel={() => setPending(undefined)}
        />
      )}
    </form>
  );
}
