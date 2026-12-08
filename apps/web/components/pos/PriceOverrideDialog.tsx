'use client';

import { type Mmk, type SaleItemDto, localized, moneyFromWire, moneyToWire } from '@point/shared';
import { Button, FormAlert, FormField, MoneyInput, MoneyText, ReasonDialog } from '@point/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { ScreenProblem } from '../../lib/pos/problem';

// "Change price" (AD-RSN-01 · AD-RSN-02 · AD-FORM-11 · add-price-override design D4 · owner PO1 ★): the shared
// reason dialog titled "Change price" with the line's name, the list price read-only, the money field prefilled
// with the charged price, a required free-text reason and "Use list price". Save stays disabled while the amount
// is empty or equals the charged price, or — for a price other than the list price — while the reason is blank;
// the list price itself needs no reason (it resets the override). The buttons wait while the request runs
// (AD-NET-01); a refusal of the request reads inside the dialog.

export interface PriceChange {
  readonly unit_price_amount: number;
  /** Absent for the list price (the reset takes none). */
  readonly reason?: string;
}

export interface PriceOverrideDialogProps {
  readonly item: SaleItemDto;
  /** True while the request runs. */
  readonly busy: boolean;
  /** The refusal of the last request, shown in the dialog. */
  readonly problem: ScreenProblem | null;
  /** Resolves true once the request was answered 200: the dialog then closes. */
  readonly onSubmit: (change: PriceChange) => Promise<boolean>;
  readonly onCancel: () => void;
}

export function PriceOverrideDialog({
  item,
  busy,
  problem,
  onSubmit,
  onCancel,
}: PriceOverrideDialogProps) {
  const t = useTranslations('pos.price');
  const tAction = useTranslations('common.action');
  const locale = useLocale() as 'my' | 'en';
  const charged = moneyFromWire(item.unit_price_amount);
  const list = moneyFromWire(item.list_price_amount);
  const [amount, setAmount] = useState<Mmk | null>(charged);
  const isList = amount === list;
  const submit = async (change: PriceChange) => {
    if (await onSubmit(change)) onCancel();
  };
  return (
    <ReasonDialog
      open
      title={t('title')}
      consequence={localized(item, 'description', locale)}
      source={{ type: 'free' }}
      note={isList ? 'optional' : 'by-reason'}
      noteLabel={t('reason')}
      noteMaxLength={1000}
      confirmLabel={tAction('save')}
      confirmDisabled={({ note }) =>
        busy || amount === null || amount === charged || (!isList && note === '')
      }
      alert={problem === null ? undefined : <FormAlert problem={problem} />}
      onCancel={onCancel}
      onConfirm={(result) => {
        if (amount === null) return undefined;
        const reason = result.note ?? '';
        return submit({
          unit_price_amount: moneyToWire(amount),
          ...(isList || reason === '' ? {} : { reason }),
        });
      }}
    >
      <div className="grid gap-3">
        <p className="flex justify-between text-sm" data-testid="price-list">
          <span>{t('list')}</span>
          <MoneyText amount={list} />
        </p>
        <div data-testid="price-amount">
          <FormField label={t('new')} required>
            {(field) => <MoneyInput {...field} value={amount} onChange={setAmount} />}
          </FormField>
        </div>
        {item.price_overridden && (
          <Button
            disabled={busy}
            data-testid="price-use-list"
            onClick={() => void submit({ unit_price_amount: moneyToWire(list) })}
          >
            {t('useList')}
          </Button>
        )}
      </div>
    </ReasonDialog>
  );
}
