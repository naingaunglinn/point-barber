'use client';

import { useLocale, useTranslations } from 'next-intl';
import { z } from 'zod';

import { isLocale } from '@point/i18n';
import { type StockTransferWithWarnings, localized } from '@point/shared';

import { quantityText } from '../stock/format';
import { useBranchName } from './use-names';

// The warnings of a send and a receive as sentences (add-stock-transfers spec "Sending never blocks on stock" ·
// design D6 · D7 · D11 · AD-STK-04): `negative_stock` and `low_stock` of the branch the stock moved at ("Stock of
// Pomade at Point 1.0 is now −3") and `inactive_product`. `short_received` / `over_received` are not repeated:
// the received page shows the same difference as the "Short N" / "Over N" flag of each line. AD-TOAST-01 keeps
// one toast at a time, so the screen shows the sentences in one toast, after the confirmation.

const stockParams = z.object({
  branch_id: z.string(),
  product_id: z.string(),
  quantity_on_hand: z.number(),
});
const productParams = z.object({ product_id: z.string() });

export function useWarningSentences(): (transfer: StockTransferWithWarnings) => string[] {
  const t = useTranslations('transfers.warning');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const branchName = useBranchName();
  return (transfer) => {
    const productName = (productId: string) => {
      const line = transfer.items.find((item) => item.product.id === productId);
      return line === undefined ? '' : localized(line.product, 'name', locale);
    };
    return transfer.warnings.flatMap((warning) => {
      if (warning.code === 'negative_stock' || warning.code === 'low_stock') {
        const params = stockParams.safeParse(warning.params);
        if (!params.success) return [];
        return [
          t(warning.code === 'negative_stock' ? 'negativeStock' : 'lowStock', {
            product: productName(params.data.product_id),
            branch: branchName(params.data.branch_id),
            quantity: quantityText(params.data.quantity_on_hand),
          }),
        ];
      }
      if (warning.code === 'inactive_product') {
        const params = productParams.safeParse(warning.params);
        return params.success
          ? [t('inactiveProduct', { product: productName(params.data.product_id) })]
          : [];
      }
      return [];
    });
  };
}
