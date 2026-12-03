'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type AdjustmentCreate,
  type Problem,
  type ProductPick,
  StockLimits,
  localized,
} from '@point/shared';
import { Button, ChoiceGroup, Dialog, FormAlert, FormField, TextInput, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useAdjustStock, useAdjustmentReasons } from '../../lib/stock/queries';
import { ProductPicker } from './ProductPicker';

// The adjustment dialog (add-stock-levels-usage spec "The adjustment dialog records an addition or a removal
// with a reason" · design D14 · AD-STK-05 · AD-FORM-04 / 14 · AD-NET-01 · P6.STK.07): the product (the picker
// with `purpose=adjust`, preset from a levels row), *Add* or *Remove* and a quantity of 1 – 100,000 (sent as a
// positive or negative `quantity_delta`), a reason among the ACTIVE reasons (radio buttons up to 7, a
// searchable list from 8 — the ChoiceGroup) and an optional note. One `Idempotency-Key` is made when the
// dialog opens and kept until it closes, so a retry after a lost reply sends the same key.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
type Direction = 'add' | 'remove';
interface ProductName {
  readonly id: string;
  readonly name_mm: string;
  readonly name_en?: string | null | undefined;
}
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const QUANTITY = /^\d{1,6}$/;

export interface AdjustmentDialogProps {
  readonly branchId: string;
  /** A product chosen from a levels row; the picker is shown when absent. */
  readonly product?: {
    readonly id: string;
    readonly name_mm: string;
    readonly name_en: string | null;
  };
  readonly onClose: () => void;
}

export function AdjustmentDialog({ branchId, product: preset, onClose }: AdjustmentDialogProps) {
  const t = useTranslations('stock.adjust');
  const tCommon = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const [key] = useState(() => crypto.randomUUID());
  const reasons = useAdjustmentReasons();
  const save = useAdjustStock();
  const [product, setProduct] = useState<ProductName | undefined>(preset);
  const [direction, setDirection] = useState<Direction>('add');
  const [quantity, setQuantity] = useState('');
  const [reasonId, setReasonId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState<readonly string[]>([]);
  const [alert, setAlert] = useState<Refusal | null>(null);

  const submit = async () => {
    const wrong: string[] = [];
    const amount = QUANTITY.test(quantity.trim()) ? Number(quantity.trim()) : 0;
    if (amount < 1 || amount > StockLimits.ADJUSTMENT_DELTA_MAX) wrong.push('quantity');
    if (reasonId === null) wrong.push('reason');
    if (product === undefined) wrong.push('product');
    setMissing(wrong);
    if (wrong.length > 0 || reasonId === null || product === undefined) return;
    setAlert(null);
    const body: AdjustmentCreate = {
      branch_id: branchId,
      product_id: product.id,
      quantity_delta: direction === 'add' ? amount : -amount,
      reason_id: reasonId,
      ...(note.trim() === '' ? {} : { note: note.trim() }),
    };
    try {
      await save.mutateAsync({ body, key });
      toast.success(t('save'));
      onClose();
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : NO_ANSWER);
    }
  };

  const error = (field: string) => (missing.includes(field) ? { code: 'required' } : undefined);
  const options = (reasons.data ?? []).map((reason) => ({
    value: reason.id,
    label: localized(reason, 'name', locale),
  }));

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('title')}
      footer={
        <>
          <Button onClick={onClose}>{tCommon('cancel')}</Button>
          <Button
            variant="primary"
            loading={save.isPending}
            onClick={() => void submit()}
            data-testid="adjust-save"
          >
            {t('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4" data-testid="adjustment-dialog">
        {alert === null ? null : <FormAlert problem={alert} data-testid="adjust-alert" />}
        <FormField label={t('product')} required {...fieldError(error('product'))}>
          {() =>
            product === undefined ? (
              <ProductPicker
                branchId={branchId}
                purpose="adjust"
                onPick={(picked: ProductPick) => setProduct(picked)}
              />
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold break-words" data-testid="adjust-product">
                  {localized(product, 'name', locale)}
                </span>
                {preset === undefined ? (
                  <Button onClick={() => setProduct(undefined)}>{t('changeProduct')}</Button>
                ) : null}
              </div>
            )
          }
        </FormField>
        <ChoiceGroup<Direction>
          label={t('direction')}
          value={direction}
          onChange={setDirection}
          options={[
            { value: 'add', label: t('add'), testId: 'adjust-add' },
            { value: 'remove', label: t('remove'), testId: 'adjust-remove' },
          ]}
        />
        <FormField label={t('quantity')} required {...fieldError(error('quantity'))}>
          {(control) => (
            <TextInput {...control} value={quantity} onChange={setQuantity} inputMode="numeric" />
          )}
        </FormField>
        <ChoiceGroup
          label={t('reason')}
          required
          value={reasonId}
          onChange={setReasonId}
          options={options}
          searchLabel={t('reasonSearch')}
          {...fieldError(error('reason'))}
          data-testid="adjust-reason"
        />
        <FormField label={t('note')}>
          {(control) => (
            <TextInput
              {...control}
              value={note}
              onChange={setNote}
              multiline
              maxLength={StockLimits.ADJUSTMENT_NOTE_MAX}
            />
          )}
        </FormField>
      </div>
    </Dialog>
  );
}

/** `error` as an optional prop, so `exactOptionalPropertyTypes` accepts an absent error. */
const fieldError = (error: { code: string } | undefined) => (error === undefined ? {} : { error });
