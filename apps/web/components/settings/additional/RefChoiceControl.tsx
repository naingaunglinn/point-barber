'use client';

import { useLocale } from 'next-intl';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';
import { ChoiceGroup, ErrorState, type FieldError, Skeleton } from '@point/ui';

import { screenProblem } from '../../../lib/pos/problem';
import { useAdjustmentReasons } from '../../../lib/stock/queries';

// The control of a `ref:stock_adjustment_reasons` key (add-product-lines task 7.5 · AD-SET-01 · AD-FORM-14 ·
// PL8 ★): a `ChoiceGroup` of the ACTIVE reasons of `GET /v1/stock-adjustment-reasons` — radio buttons up to
// 7, a searchable combobox from 8 — each by its name in the user's language with the other as fallback; the
// stored value is the reason's id, never shown. A refusal (`reason_inactive`) is the `error` under the
// control; the form then reloads the list, so the reason that was turned off meanwhile is gone.

export interface RefChoiceControlProps {
  readonly label: string;
  readonly helper: string | undefined;
  readonly value: string | null;
  readonly onChange: (id: string) => void;
  readonly error: FieldError | undefined;
  readonly testId: string;
}

export function RefChoiceControl({
  label,
  helper,
  value,
  onChange,
  error,
  testId,
}: RefChoiceControlProps) {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const reasons = useAdjustmentReasons();
  if (reasons.data === undefined) {
    return (
      <div className="flex flex-col gap-1.5" data-testid={`${testId}-reasons-state`}>
        <p className="text-sm font-semibold">{label}</p>
        {reasons.isError ? (
          <ErrorState problem={screenProblem(reasons.error)} onRetry={() => reasons.refetch()} />
        ) : (
          <div aria-busy="true">
            <Skeleton shape="text" />
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      <ChoiceGroup
        label={label}
        required
        options={reasons.data.map((reason) => ({
          value: reason.id,
          label: localized(reason, 'name', locale),
          testId: `${testId}-choice-${reason.id}`,
        }))}
        value={value}
        onChange={onChange}
        {...(error === undefined ? {} : { error })}
        data-testid={`${testId}-choices`}
      />
      {helper === undefined ? null : <p className="text-sm text-muted-foreground">{helper}</p>}
    </div>
  );
}
