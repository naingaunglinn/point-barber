'use client';

import { useTranslations } from 'next-intl';

import { moneyFromWire } from '@point/shared';
import { MoneyText } from '@point/ui';

// "Last purchase cost" of the product page (spec "The product page and the count review show the cost when it is
// given" · P6.PRD.04 · PU8 ★ · task 7.5): shown only when `last_unit_cost_amount` is not null; display only. The
// product page of add-product-catalogue mounts it in its detail rows.

export function LastPurchaseCost({ amount }: Readonly<{ amount: number | null | undefined }>) {
  const t = useTranslations('purchases');
  if (amount === null || amount === undefined) return null;
  return (
    <div className="flex items-center justify-between gap-3" data-testid="last-purchase-cost">
      <dt className="text-sm text-muted-foreground">{t('lastCost')}</dt>
      <dd className="font-semibold">
        <MoneyText amount={moneyFromWire(amount)} />
      </dd>
    </div>
  );
}
