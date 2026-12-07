'use client';

import { TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';

import {
  type CommissionPlan,
  CommissionLimits,
  CommissionPlanStatus,
  ErrorCode,
  type Problem,
  type TiersInvalidReason,
  TIERS_INVALID_REASONS,
} from '@point/shared';
import {
  BilingualInput,
  Button,
  ChoiceGroup,
  FormAlert,
  FormField,
  TextInput,
  toast,
  useUnsavedChanges,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { type PlanFormValues, rateCodeOf, violationOf } from '../../lib/commission/form-values';
import { TierEditor } from './TierEditor';

// The plan form, create and edit (add-commission-plans spec "Create a plan" · "Edit a plan…" · "A plan is in
// use…" · AD-PAY-04 · AD-FORM-01 … 05 · AD-FORM-08 · AD-RT-02 · design D9): the names (Myanmar required), the
// description, on edit the status, and the tier editor. The tiers are judged here with the API's own rules
// before Save; the server's `tiers_invalid` reason (a request that got past the screen) is worded in the alert.
// 409 `already_exists` lands under the name, 409 `conflict` keeps the input and shows the banner with Reload
// (AD-RT-02), any other refusal is the inline alert at the top (AD-FORM-04). Leaving with unsaved edits asks
// first, through the shared guard of @point/ui (AD-FORM-08). A plan in use (`in_use`) shows its tiers locked,
// with the text "Create a new version"; its name, description and status stay editable (AD-PAY-04 = A).
// Without `commission.update` an existing plan is shown as text, with no Save.

// Above the bottom navigation below 768 px, at the bottom of the window from 768 px (as the branch form).
const ACTION_BAR =
  'sticky bottom-[calc(--spacing(14)+1px+env(safe-area-inset-bottom))] z-10 flex items-center gap-2 border-t border-border bg-background py-3 md:bottom-0 md:justify-end';

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };

export interface PlanFormProps {
  /** The edited plan; absent on create. */
  readonly plan?: CommissionPlan;
  readonly defaultValues: PlanFormValues;
  /** The form may be changed: `commission.create` on create, `commission.update` on edit. */
  readonly editable: boolean;
  readonly save: (values: PlanFormValues) => Promise<CommissionPlan>;
  readonly onSaved: (plan: CommissionPlan) => void;
  readonly onCancel: () => void;
  /** Loads the plan again after a 409 `conflict` (AD-RT-02). */
  readonly onReload?: () => void | Promise<unknown>;
  /** Told whether the form holds unsaved edits. */
  readonly onDirtyChange?: (dirty: boolean) => void;
}

const bigintText = (_key: string, value: unknown): unknown =>
  typeof value === 'bigint' ? value.toString() : value;
const same = (a: PlanFormValues, b: PlanFormValues) =>
  JSON.stringify(a, bigintText) === JSON.stringify(b, bigintText);

const isReason = (value: unknown): value is TiersInvalidReason =>
  (TIERS_INVALID_REASONS as readonly unknown[]).includes(value);

function Section({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <section className="grid gap-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function PlanForm({
  plan,
  defaultValues,
  editable,
  save,
  onSaved,
  onCancel,
  onReload,
  onDirtyChange,
}: PlanFormProps) {
  const t = useTranslations('commission');
  const tError = useTranslations('error');
  const tStatus = useTranslations('status.commission_plans');
  const tAction = useTranslations('common.action');
  const [values, setValues] = useState(defaultValues);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [reason, setReason] = useState<TiersInvalidReason | null>(null);
  const [conflict, setConflict] = useState(false);
  const [taken, setTaken] = useState(false);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const dirty = !same(values, defaultValues);
  const locked = plan?.in_use === true;

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useUnsavedChanges(dirty);

  const change = (next: Partial<PlanFormValues>) => {
    setValues((current) => ({ ...current, ...next }));
    setTaken(false);
  };
  const nameMissing = values.name_mm.trim() === '';
  // What stops a save before the API is asked: no name, a rate that is no number, a broken tier rule.
  const incomplete =
    nameMissing ||
    (!locked &&
      (values.tiers.some((row) => rateCodeOf(row.rate) !== null) ||
        violationOf(values.tiers) !== null));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    setAlert(null);
    setReason(null);
    setConflict(false);
    if (incomplete) return;
    setSaving(true);
    try {
      const saved = await save(values);
      toast.success(t('form.saved'));
      onSaved(saved);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert(NO_ANSWER);
      } else if (error.problem.code === ErrorCode.ALREADY_EXISTS) {
        setTaken(true);
      } else if (error.problem.code === ErrorCode.CONFLICT) {
        setConflict(true);
      } else {
        setAlert(error.problem);
        const hint = error.problem.context?.reason;
        if (error.problem.code === ErrorCode.TIERS_INVALID && isReason(hint)) setReason(hint);
      }
    } finally {
      setSaving(false);
    }
  };

  // Reload after a stale save: a load that fails keeps the banner and the input, and the alert says why.
  const reload = async () => {
    setAlert(null);
    try {
      await onReload?.();
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  const nameError = taken
    ? { code: ErrorCode.ALREADY_EXISTS }
    : tried && nameMissing
      ? { code: 'required', message: tError('required') }
      : undefined;

  return (
    <form
      noValidate
      className="grid gap-8"
      data-testid="plan-form"
      onSubmit={(event) => void submit(event)}
    >
      {conflict && onReload !== undefined ? (
        <div
          role="alert"
          data-testid="plan-conflict-banner"
          className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-warning-subtle p-3"
        >
          <TriangleAlert aria-hidden className="size-5 shrink-0 text-warning" />
          <p className="min-w-0 flex-1 text-sm">{t('form.conflict')}</p>
          <Button onClick={() => void reload()} data-testid="plan-reload">
            {t('form.reload')}
          </Button>
        </div>
      ) : null}
      {alert === null ? null : (
        <div className="grid gap-1" data-testid="plan-alert">
          <FormAlert problem={alert} />
          {reason === null ? null : (
            <p className="text-sm text-destructive" data-testid="plan-alert-reason">
              {t(`tiersReason.${reason}`)}
            </p>
          )}
        </div>
      )}

      <Section title={t('form.section.plan')}>
        <FormField
          label={t('form.field.name')}
          required
          {...(nameError === undefined ? {} : { error: nameError })}
        >
          {(control) =>
            editable ? (
              <BilingualInput
                {...control}
                value={{ mm: values.name_mm, en: values.name_en === '' ? null : values.name_en }}
                onChange={(next) => change({ name_mm: next.mm, name_en: next.en ?? '' })}
                maxLength={CommissionLimits.NAME_MAX}
                testIds={{ mm: 'plan-name-mm', en: 'plan-name-en' }}
              />
            ) : (
              <p className="font-semibold" data-testid="plan-name-text">
                {values.name_mm}
                {values.name_en === '' ? '' : ` / ${values.name_en}`}
              </p>
            )
          }
        </FormField>
        <FormField label={t('form.field.description')}>
          {(control) =>
            editable ? (
              <TextInput
                {...control}
                multiline
                value={values.description}
                onChange={(description) => change({ description })}
                data-testid="plan-description"
              />
            ) : (
              <p data-testid="plan-description-text">{values.description}</p>
            )
          }
        </FormField>
        {plan === undefined ? null : (
          <ChoiceGroup
            label={t('form.field.status')}
            options={[
              {
                value: String(CommissionPlanStatus.ACTIVE),
                label: tStatus('ACTIVE'),
                testId: 'plan-status-active',
                disabled: !editable,
              },
              {
                value: String(CommissionPlanStatus.INACTIVE),
                label: tStatus('INACTIVE'),
                testId: 'plan-status-inactive',
                disabled: !editable,
              },
            ]}
            value={String(values.status)}
            onChange={(status) => change({ status: Number(status) as CommissionPlanStatus })}
          />
        )}
      </Section>

      <Section title={t('form.section.tiers')}>
        {locked ? (
          <div className="grid gap-1" data-testid="plan-locked-note">
            <p>{t('plan.lockedTiers')}</p>
            <p className="font-semibold">{t('plan.new_version')}</p>
          </div>
        ) : null}
        <TierEditor
          rows={values.tiers}
          onChange={(tiers) => change({ tiers })}
          locked={locked || !editable}
        />
      </Section>

      {editable ? (
        <div className={ACTION_BAR}>
          <Button onClick={onCancel} data-testid="plan-cancel">
            {tAction('cancel')}
          </Button>
          <Button type="submit" variant="primary" loading={saving} data-testid="plan-save">
            {tAction('save')}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
