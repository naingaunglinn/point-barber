'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect, useState } from 'react';

import { ErrorCode, type Problem } from '@point/shared';
import { Button, FormAlert, applyProblem, toast, useUnsavedChanges } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import type { ServiceWriteAnswer } from '../../lib/services/service-queries';
import type { ServiceBody, ServiceForm } from './ServiceFields';

// The shell every service form shares — the create form and the Details, Branches and Website tabs
// (add-service-catalogue design D11 · AD-FORM-02 · AD-FORM-04 · AD-FORM-08 · AD-RT-02): the server's
// `errors[]` land under their fields, 409 `already_exists` under *Name*, 409 `conflict` shows
// `error.conflict` in the inline alert with Reload and keeps the input, and any other refusal
// (`category_inactive`, `options_required`, …) is the inline alert at the top, never only a toast. Leaving
// with unsaved edits asks through the shared guard of @point/ui (AD-FORM-08). The action bar sticks to the
// bottom, above the bottom navigation on a phone (AD-LAY-03 / 04), as on the branch form.

const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

/** A refusal as the form shows it; a request that got no answer is `unknown` (the offline banner says why). */
type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export interface ServiceFormFrameProps<B extends ServiceBody> {
  readonly form: ServiceForm<B>;
  readonly testId: string;
  readonly save: (body: B) => Promise<ServiceWriteAnswer>;
  readonly onSaved: (answer: ServiceWriteAnswer) => void;
  /** Leaves the form; absent on a tab, which has no Cancel. */
  readonly onCancel?: () => void;
  /** Loads the service again after a 409 `conflict` (AD-RT-02); a failed load throws. */
  readonly onReload?: () => void | Promise<unknown>;
  /** Told whether the form holds unsaved edits. */
  readonly onDirtyChange?: (dirty: boolean) => void;
  readonly children: ReactNode;
}

export function ServiceFormFrame<B extends ServiceBody>({
  form,
  testId,
  save,
  onSaved,
  onCancel,
  onReload,
  onDirtyChange,
  children,
}: ServiceFormFrameProps<B>) {
  const t = useTranslations();
  const [alert, setAlert] = useState<Refusal | null>(null);
  const dirty = form.formState.isDirty;

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  // Leaving with unsaved edits — Cancel, a link, Back, closing the tab — asks through the one shared guard.
  useUnsavedChanges(dirty);

  const submit = form.handleSubmit(async (body) => {
    setAlert(null);
    try {
      const saved = await save(body);
      toast.success(t('services.toast.saved'));
      onSaved(saved);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
        return;
      }
      const { problem } = error;
      if (problem.code === ErrorCode.ALREADY_EXISTS) {
        form.setError(
          'name_mm',
          { type: ErrorCode.ALREADY_EXISTS, message: '{}' },
          { shouldFocus: true },
        );
      } else {
        setAlert(applyProblem(form, problem));
      }
    }
  });

  // Reload after a stale save: a load that fails keeps the alert and the input, and says why (CG-ERR-01).
  const reload =
    onReload === undefined
      ? undefined
      : async () => {
          try {
            await onReload();
            setAlert(null);
          } catch (error) {
            setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
          }
        };

  return (
    <form
      noValidate
      className="grid gap-8"
      data-testid={testId}
      onSubmit={(event) => void submit(event)}
    >
      {alert === null ? null : (
        <div className="grid gap-2" data-testid="service-alert">
          <FormAlert problem={alert} />
          {alert.code === ErrorCode.CONFLICT && reload !== undefined ? (
            <div>
              <Button onClick={reload} data-testid="service-reload">
                {t('services.form.reload')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
      {children}
      <div className={ACTION_BAR}>
        {onCancel === undefined ? null : (
          <Button onClick={onCancel} data-testid="service-cancel">
            {t('common.action.cancel')}
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          loading={form.formState.isSubmitting}
          data-testid="service-save"
        >
          {t('common.action.save')}
        </Button>
      </div>
    </form>
  );
}
