'use client';

import { useTranslations } from 'next-intl';

import type { ProductPick } from '@point/shared';
import { Sheet } from '@point/ui';

import { ProductPicker } from '../stock/ProductPicker';

// "＋ Add product" (AD-POS-04 · add-product-lines design D14 · task 7.1): a bottom sheet around the shared
// product picker with `purpose` = `sale` for the sale's branch — products sold to customers, with their price
// and the stock at the branch; a shop-use product is never listed (the API's purpose filter). The screen
// that hosts it decides what a pick does.

export interface ProductSheetProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly branchId: string;
  readonly onPick: (product: ProductPick) => void;
}

export function ProductSheet({ open, onOpenChange, branchId, onPick }: ProductSheetProps) {
  const t = useTranslations('pos.product');
  return (
    <Sheet open={open} onOpenChange={onOpenChange} side="bottom" title={t('add')}>
      <ProductPicker branchId={branchId} purpose="sale" onPick={onPick} />
    </Sheet>
  );
}
