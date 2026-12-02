'use client';

import { useTranslations } from 'next-intl';

import { moneyFromWire } from '@point/shared';
import { MoneyText } from '@point/ui';

// "Last purchase cost" of the product page (add-purchases spec "The product page and the count review show the
// cost when it is given" · AD-STK-01 · P6.PRD.04 · PU8 ★ · task 7.5): the unit cost of the latest POSTED purchase
// line the caller may see (`last_unit_cost_amount`), shown only when it is given — nothing when it is null,
// because a caller with no purchase code, or with none of the branches, gets null. Display only: no stored
// amount changes. The product page (add-product-catalogue 7.6) mounts it in its detail rows.

export function LastPurchaseCost({
  amount,
}: Readonly<{ amount: number | null | undefined }>) {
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
