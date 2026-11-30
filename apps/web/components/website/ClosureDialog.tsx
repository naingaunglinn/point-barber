'use client';

import { useTranslations } from 'next-intl';
import { useId, useState } from 'react';

import {
  type BranchClosure,
  type ClosureCreateBody,
  type ClosureResult,
  type ClosureUpdateBody,
  ErrorCode,
  WebsiteLimits,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  DateInput,
  Dialog,
  FormAlert,
  FormField,
  applyProblem,
  fieldErrorOf,
  useAppForm,
  useTextField,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import {
  type ClosureFormValues,
  closureValues,
  createFormSchema,
  emptyClosureValues,
  updateFormSchema,
} from '../../lib/website/closure-values';
import { useCreateClosure, useUpdateClosure } from '../../lib/website/queries';
import { ConflictBanner } from './OnWebsiteCard';

// The add / edit closure dialog (spec "The branch screen keeps the public card, the weekly hours and the
// closures" · P8.WEB.06 / 07 · P8-RULE-12 · owner WM4 ★ · AD-FORM-01 / 02 / 03 / 04 / 09 · AD-RT-02 · task
// 7.5): the start and end dates (`DateInput`) and the Myanmar / English notice (`BilingualInput`, Myanmar
// required). On a closure that has started the start date is text — only its end date and notices can
// change. The server's `errors[]` land under their fields; a refusal that names no field — `date_in_past`,
// `closure_overlap`, `closure_started`, `closure_past`, `range_too_long` — is the alert at the top;
// 409 `conflict` keeps the input and offers Reload. A saved closure hands its result to the screen, which
// lists the bookings inside it.

type Refusal = { code: string; request_id: string; context?: Readonly<Record<string, unknown>> };
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

/** The numbers and texts of a problem's `context`, as the message's placeholders (`max_days`). */
function paramsOf(refusal: Refusal): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(refusal.context ?? {}).filter(
      (entry): entry is [string, string | number] =>
        typeof entry[1] === 'string' || typeof entry[1] === 'number',
    ),
  );
}

export interface ClosureDialogProps {
  readonly branchId: string;
  /** The closure being edited; absent for *Add closure*. */
  readonly closure?: BranchClosure;
  readonly onClose: () => void;
  readonly onSaved: (result: ClosureResult) => void;
  /** Loads the closure again after a 409 `conflict`; answers the stored closure. */
  readonly onReload: () => Promise<BranchClosure | undefined>;
}

export function ClosureDialog(props: ClosureDialogProps) {
  const t = useTranslations('website.closures');
  // After Reload the form starts again from the stored closure (AD-RT-02).
  const [closure, setClosure] = useState(props.closure);
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : props.onClose())}
      title={closure === undefined ? t('add') : t('edit_title')}
    >
      <ClosureForm
        key={closure?.updated_at ?? 'new'}
        {...props}
        closure={closure}
        onReload={async () => {
          const next = await props.onReload();
          setClosure(next);
          return next;
        }}
      />
    </Dialog>
  );
}

function ClosureForm({ branchId, closure, onClose, onSaved, onReload }: ClosureDialogProps) {
  const t = useTranslations();
  const formId = useId();
  const stored = closure === undefined ? emptyClosureValues() : closureValues(closure);
  const form = useAppForm<ClosureFormValues, ClosureCreateBody | ClosureUpdateBody>(
    closure === undefined
      ? createFormSchema(branchId)
      : updateFormSchema(stored, closure.updated_at),
    { defaultValues: stored },
  );
  const create = useCreateClosure();
  const update = useUpdateClosure(closure?.id ?? '');
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const start = useTextField(form, 'start_date');
  const end = useTextField(form, 'end_date');
  const mm = useTextField(form, 'notice_mm');
  const en = useTextField(form, 'notice_en');
  const errors = form.formState.errors;
  useUnsavedChanges(form.formState.isDirty);
  // A closure that has started keeps its start date (WM4 ★ — 422 `closure_started`): it is text here.
  const started = closure?.state === 'current';

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    setConflict(false);
    // Nothing changed: no request, so `updated_at` does not move for nothing.
    if (closure !== undefined && Object.keys(body).length === 1) {
      onClose();
      return;
    }
    try {
      onSaved(
        await ('expected_updated_at' in body ? update.mutateAsync(body) : create.mutateAsync(body)),
      );
      onClose();
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
      } else if (error.problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        const rest = applyProblem(form, error.problem);
        const context = (error.problem as { context?: Record<string, unknown> }).context;
        setAlert(rest === null ? null : { ...rest, ...(context === undefined ? {} : { context }) });
      }
    }
  });

  const reload = async () => {
    setAlert(null);
    try {
      await onReload();
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  const dateField = (
    name: 'start_date' | 'end_date',
    field: { readonly value: string; readonly onChange: (next: string) => void },
    label: string,
    disabled = false,
  ) => (
    <div data-testid={`closure-field-${name}`}>
      <FormField label={label} required error={fieldErrorOf(errors, name)}>
        {(control) => (
          <DateInput
            {...control}
            value={field.value === '' ? null : field.value}
            onChange={(next) => field.onChange(next ?? '')}
            onBlur={() => form.trigger(name)}
            disabled={disabled}
          />
        )}
      </FormField>
    </div>
  );

  return (
    <form
      id={formId}
      noValidate
      className="grid gap-6"
      data-testid="closure-form"
      onSubmit={(event) => void submit(event)}
    >
      {conflict ? <ConflictBanner onReload={reload} testId="closure-conflict" /> : null}
      {alert === null ? null : (
        <FormAlert problem={alert} params={paramsOf(alert)} data-testid="closure-alert" />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {dateField('start_date', start, t('website.closures.field.start'), started)}
        {dateField('end_date', end, t('website.closures.field.end'))}
      </div>
      <div data-testid="closure-field-notice_mm">
        <FormField
          label={t('website.closures.field.notice')}
          error={fieldErrorOf(errors, 'notice_mm') ?? fieldErrorOf(errors, 'notice_en')}
        >
          {(control) => (
            <BilingualInput
              {...control}
              required
              maxLength={WebsiteLimits.CLOSURE_NOTICE}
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
              testIds={{ mm: 'closure-notice-mm', en: 'closure-notice-en' }}
            />
          )}
        </FormField>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button onClick={onClose} data-testid="closure-cancel">
          {t('common.action.cancel')}
        </Button>
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="closure-save"
        >
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  );
}
