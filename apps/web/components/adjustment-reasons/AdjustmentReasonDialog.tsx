'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

import {
  type AdjustmentReason,
  type AdjustmentReasonCreate,
  AdjustmentReasonLimits,
  type AdjustmentReasonRename,
  ErrorCode,
  type Problem,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  Dialog,
  FormAlert,
  FormField,
  applyProblem,
  fieldErrorOf,
  toast,
  useAppForm,
  useTextField,
} from '@point/ui';

import {
  type AdjustmentReasonFormValues,
  createFormSchema,
  emptyReasonValues,
  reasonValues,
  renameFormSchema,
} from '../../lib/adjustment-reasons/form-values';
import {
  useCreateAdjustmentReason,
  useRenameAdjustmentReason,
} from '../../lib/adjustment-reasons/queries';
import { ApiProblem } from '../../lib/api/client';

// The add / rename dialog of a stock adjustment reason (add-product-catalogue spec "The adjustment reasons
// screen" · AD-FORM-01 / 02 / 04 / 08 / 09 · AD-RT-02 · design D11): the Myanmar name (`BilingualInput`,
// required) and the English one — nothing else: the status has its own action (P6.RSN.04) and the position its
// own list. Validated with the API's schema; the server's `errors[]` under their fields, 409 `already_exists`
// under the name, 409 `conflict` (with Reload) in the alert at the top. Closing with edits asks "Discard
// changes?".

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

export interface AdjustmentReasonDialogProps {
  /** The reason being renamed; absent for Add reason. */
  readonly reason?: AdjustmentReason;
  readonly onClose: () => void;
  /** Loads the list again after a 409 `conflict`; answers the stored reason. */
  readonly onReload: () => Promise<AdjustmentReason | undefined>;
}

export function AdjustmentReasonDialog(props: AdjustmentReasonDialogProps) {
  // After Reload the form starts again from the stored reason (AD-RT-02).
  const [reason, setReason] = useState(props.reason);
  return (
    <ReasonFormDialog
      key={reason?.updated_at ?? 'new'}
      {...props}
      reason={reason}
      onReload={async () => {
        const next = await props.onReload();
        setReason(next);
        return next;
      }}
    />
  );
}

function ReasonFormDialog({ reason: stored, onClose, onReload }: AdjustmentReasonDialogProps) {
  const t = useTranslations();
  const formId = useId();
  const values = stored === undefined ? emptyReasonValues() : reasonValues(stored);
  const form = useAppForm<
    AdjustmentReasonFormValues,
    AdjustmentReasonCreate | AdjustmentReasonRename
  >(stored === undefined ? createFormSchema : renameFormSchema(values, stored.updated_at), {
    defaultValues: values,
  });
  const create = useCreateAdjustmentReason();
  const rename = useRenameAdjustmentReason(stored?.id ?? '');
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const [asking, setAsking] = useState(false);
  const mm = useTextField(form, 'name_mm');
  const en = useTextField(form, 'name_en');
  const errors = form.formState.errors;
  const nameError = fieldErrorOf(errors, 'name_mm') ?? fieldErrorOf(errors, 'name_en');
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
    setConflict(false);
    // Nothing changed: no request, so `updated_at` does not move for nothing.
    if ('expected_updated_at' in body && Object.keys(body).length === 1) {
      onClose();
      return;
    }
    try {
      await ('expected_updated_at' in body ? rename.mutateAsync(body) : create.mutateAsync(body));
      toast.success(t('adjustment_reasons.toast.saved'));
      onClose();
    } catch (error) {
      const problem = refusalOf(error);
      if (problem.code === ErrorCode.ALREADY_EXISTS) {
        form.setError('name_mm', { type: ErrorCode.ALREADY_EXISTS }, { shouldFocus: true });
      } else if (problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        setAlert(error instanceof ApiProblem ? applyProblem(form, error.problem) : NO_ANSWER);
      }
    }
  });

  const reload = async () => {
    setAlert(null);
    try {
      await onReload();
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : close())}
      title={
        stored === undefined
          ? t('adjustment_reasons.form.titleNew')
          : t('adjustment_reasons.form.titleRename')
      }
    >
      <form
        id={formId}
        noValidate
        className="grid gap-6"
        data-testid="adjustment-reason-form"
        onSubmit={(event) => void submit(event)}
      >
        {conflict ? (
          <div
            className="flex flex-wrap items-center gap-3"
            data-testid="adjustment-reason-conflict"
          >
            <FormAlert problem={{ code: ErrorCode.CONFLICT, request_id: '' }} />
            <Button onClick={reload} data-testid="adjustment-reason-reload">
              {t('settings.company.reload')}
            </Button>
          </div>
        ) : null}
        {alert === null ? null : (
          <FormAlert problem={alert} data-testid="adjustment-reason-alert" />
        )}

        <div data-testid="adjustment-reason-field-name_mm">
          <FormField label={t('adjustment_reasons.field.name')} error={nameError}>
            {(control) => (
              <BilingualInput
                {...control}
                required
                maxLength={AdjustmentReasonLimits.NAME_MAX}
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
                testIds={{ mm: 'adjustment-reason-name-mm', en: 'adjustment-reason-name-en' }}
              />
            )}
          </FormField>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button onClick={close} data-testid="adjustment-reason-cancel">
            {t('common.action.cancel')}
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={form.formState.isSubmitting}
            data-testid="adjustment-reason-save"
          >
            {t('common.action.save')}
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
