'use client';

import { useLocale, useTranslations } from 'next-intl';

import { isLocale } from '@point/i18n';
import { type BranchSummary, localized } from '@point/shared';
import {
  Button,
  ChoiceGroup,
  DataText,
  type FieldError,
  FormField,
  MoneyInput,
  MoneyText,
  TextInput,
} from '@point/ui';

import { type LineErrors, type LineValues, lineTotalOf } from '../../lib/purchases/form-values';

// One line of the draft form (spec "The purchase form" · PU3 ★ · AD-STK-03): the line's own branch (a choice
// among the caller's `purchase.create` branches, plain text when there is one), the product (chosen through the
// picker, `purpose=purchase`, at the line's branch), the quantity and the unit cost — both empty until typed —
// and the line total as typed. Errors sit under their fields.

export interface PurchaseLineRowProps {
  readonly line: LineValues;
  readonly index: number;
  readonly branches: readonly BranchSummary[];
  readonly errors: LineErrors | undefined;
  readonly onChange: (patch: Partial<LineValues>) => void;
  readonly onChoose: () => void;
  readonly onRemove: () => void;
}

/** `error` as an optional prop, so `exactOptionalPropertyTypes` accepts an absent error. */
const fieldError = (error: FieldError | undefined) => (error === undefined ? {} : { error });

export function PurchaseLineRow({
  line,
  index,
  branches,
  errors,
  onChange,
  onChoose,
  onRemove,
}: PurchaseLineRowProps) {
  const t = useTranslations('purchases.form');
  const tStock = useTranslations('stock');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const total = lineTotalOf(line);
  const branch = branches.find((candidate) => candidate.id === line.branchId);
  return (
    <li
      className="grid gap-3 rounded-md border border-border p-3 md:grid-cols-2"
      data-testid={`purchase-line-${index}`}
    >
      {branches.length > 1 ? (
        <ChoiceGroup
          label={t('branch')}
          required
          value={line.branchId === '' ? null : line.branchId}
          onChange={(branchId) => onChange({ branchId })}
          options={branches.map((candidate) => ({
            value: candidate.id,
            label: localized(candidate, 'name', locale),
          }))}
          {...fieldError(errors?.branch)}
          data-testid={`purchase-line-${index}-branch`}
        />
      ) : (
        <p className="text-sm font-semibold" data-testid={`purchase-line-${index}-branch`}>
          {branch === undefined ? null : <DataText>{localized(branch, 'name', locale)}</DataText>}
        </p>
      )}
      <FormField label={tStock('adjust.product')} required {...fieldError(errors?.product)}>
        {() => (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {line.product === null ? null : (
              <span
                className="font-semibold break-words"
                data-testid={`purchase-line-${index}-product`}
              >
                <DataText>{localized(line.product, 'name', locale)}</DataText>
              </span>
            )}
            <Button onClick={onChoose} data-testid={`purchase-line-${index}-choose`}>
              {line.product === null ? tStock('picker.title') : tStock('adjust.changeProduct')}
            </Button>
          </div>
        )}
      </FormField>
      <FormField label={t('quantity')} required {...fieldError(errors?.quantity)}>
        {(control) => (
          <TextInput
            {...control}
            value={line.quantity}
            onChange={(quantity) => onChange({ quantity })}
            inputMode="numeric"
            data-testid={`purchase-line-${index}-quantity`}
          />
        )}
      </FormField>
      <FormField label={t('unitCost')} required {...fieldError(errors?.unitCost)}>
        {(control) => (
          <MoneyInput
            {...control}
            value={line.unitCost}
            onChange={(unitCost) => onChange({ unitCost })}
          />
        )}
      </FormField>
      <p className="flex items-center justify-between gap-2 text-sm">
        <span>{t('lineTotal')}</span>
        <span className="font-semibold" data-testid={`purchase-line-${index}-total`}>
          {total === null ? '—' : <MoneyText amount={total} />}
        </span>
      </p>
      <div className="flex justify-end">
        <Button onClick={onRemove} data-testid={`purchase-line-${index}-remove`}>
          {t('removeLine')}
        </Button>
      </div>
    </li>
  );
}
