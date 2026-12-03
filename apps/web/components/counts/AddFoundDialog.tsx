'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { isLocale } from '@point/i18n';
import { CountLimits, type CountItemAdd, type ProductPick, localized } from '@point/shared';
import { Button, DataText, Dialog, FormAlert, FormField, TextInput } from '@point/ui';

import { type Refusal, refusalOf } from '../../lib/counts/problem';
import { useAddCountItem } from '../../lib/counts/queries';
import { ProductPicker } from '../stock/ProductPicker';

// "Add product found on the shelf" (add-stock-counts spec "The count screen is a blind entry step" · design D13 ·
// P6.CNT.05 · AD-STK-05): the product picker of the count's branch (`purpose=count` — its rows show no quantity),
// then an optional counted quantity, then *Add* → `POST /v1/stock-counts/{id}/items`. A product already on the
// count (409 `already_in_count`) or an archived one (422 `product_archived`) is the message at the top.

const DIGITS = /^\d+$/;

export interface AddFoundDialogProps {
  readonly countId: string;
  readonly branchId: string;
  readonly onClose: () => void;
}

export function AddFoundDialog({ countId, branchId, onClose }: AddFoundDialogProps) {
  const t = useTranslations('stock.counts');
  const tPicker = useTranslations('stock.picker');
  const tCommon = useTranslations('common.action');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const add = useAddCountItem(countId);
  const [product, setProduct] = useState<ProductPick | null>(null);
  const [quantity, setQuantity] = useState('');
  const [wrong, setWrong] = useState<string | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);

  const submit = async () => {
    const text = quantity.trim();
    let counted: number | undefined;
    if (text !== '') {
      if (!DIGITS.test(text)) {
        setWrong('invalid_type');
        return;
      }
      counted = Number(text);
      if (counted > CountLimits.QUANTITY_MAX) {
        setWrong('too_big');
        return;
      }
    }
    if (product === null) return;
    setWrong(null);
    setAlert(null);
    const body: CountItemAdd = {
      product_id: product.id,
      ...(counted === undefined ? {} : { counted_quantity: counted }),
    };
    try {
      await add.mutateAsync(body);
      onClose();
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('addFound')}
      footer={
        <>
          <Button onClick={onClose}>{tCommon('cancel')}</Button>
          {product === null ? null : (
            <Button
              variant="primary"
              loading={add.isPending}
              onClick={() => void submit()}
              data-testid="count-add-confirm"
            >
              {tCommon('add')}
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-4" data-testid="add-found-dialog">
        {alert === null ? null : <FormAlert problem={alert} data-testid="count-add-alert" />}
        {product === null ? (
          <>
            <h3 className="text-sm font-semibold">{tPicker('title')}</h3>
            <ProductPicker
              branchId={branchId}
              purpose="count"
              onPick={(picked) => {
                setAlert(null);
                setProduct(picked);
              }}
            />
          </>
        ) : (
          <>
            <p className="font-semibold break-words" data-testid="count-add-product">
              <DataText>{localized(product, 'name', locale)}</DataText>
            </p>
            <FormField
              label={t('add.quantity')}
              {...(wrong === null
                ? {}
                : { error: { code: wrong, params: { maximum: CountLimits.QUANTITY_MAX } } })}
            >
              {(control) => (
                <TextInput
                  {...control}
                  value={quantity}
                  onChange={setQuantity}
                  inputMode="numeric"
                  autoComplete="off"
                  data-testid="count-add-quantity"
                />
              )}
            </FormField>
          </>
        )}
      </div>
    </Dialog>
  );
}
