'use client';

import { useLocale, useTranslations } from 'next-intl';
import { z } from 'zod';

import { isLocale } from '@point/i18n';
import { type StockCountWithWarnings, localized } from '@point/shared';

import { quantityText } from '../stock/format';
import { useBranchName } from '../transfers/use-names';

// The warnings of a post as sentences (add-stock-counts design D13 · "Warnings of the post (`negative_stock`,
// `low_stock`) use #56's toasts" · AD-STK-05 · owner 02/Dec/2026: stock warnings use `toast.warning`): "Stock of
// Pomade at Point 3.0 is now −1" and "Stock of Shampoo at Point 3.0 is low: 1 left". The sentences are the ones of
// the transfer screens (`transfers.warning`), which say the same of the same two codes. The product comes from the
// count's own lines, which a posted count carries with their names.

const stockParams = z.object({
  branch_id: z.string(),
  product_id: z.string(),
  quantity_on_hand: z.number(),
});

export function useCountWarningSentences(): (count: StockCountWithWarnings) => string[] {
  const t = useTranslations('transfers.warning');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const branchName = useBranchName();
  return (count) =>
    count.warnings.flatMap((warning) => {
      if (warning.code !== 'negative_stock' && warning.code !== 'low_stock') return [];
      const params = stockParams.safeParse(warning.params);
      if (!params.success) return [];
      const line = count.items.find((item) => item.product.id === params.data.product_id);
      return [
        t(warning.code === 'negative_stock' ? 'negativeStock' : 'lowStock', {
          product: line === undefined ? '' : localized(line.product, 'name', locale),
          branch: branchName(params.data.branch_id),
          quantity: quantityText(params.data.quantity_on_hand),
        }),
      ];
    });
}
