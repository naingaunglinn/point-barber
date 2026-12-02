'use client';

import { type SaleDto, formatTime } from '@point/shared';
import { useLocale, useTranslations } from 'next-intl';

// The sticky header of a product-only sale (AD-POS-06 · PL9 ★ · add-product-lines task 7.4): "Product sale",
// the branch and the start time — no customer line, no performer chip, no elapsed service time (a sale of
// products has no performer and no service). It sticks under the AppShell top bar like the visit header
// (see VisitHeader for the offsets).

export interface ProductSaleHeaderProps {
  readonly sale: SaleDto;
  readonly branchName: string;
}

export function ProductSaleHeader({ sale, branchName }: ProductSaleHeaderProps) {
  const t = useTranslations('pos.productSale');
  const locale = useLocale() as 'my' | 'en';
  return (
    <header
      className="sticky top-16 z-10 grid gap-1 border-b border-border bg-background p-3 md:top-15"
      data-testid="product-sale-header"
    >
      <span className="text-lg font-semibold">{t('header')}</span>
      <div className="flex flex-wrap gap-x-3 text-sm text-muted-foreground">
        <span>{branchName}</span>
        <span data-testid="product-sale-started">
          {t('started', { time: formatTime(sale.created_at, { locale }) })}
        </span>
      </div>
    </header>
  );
}
