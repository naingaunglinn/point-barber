'use client';

import { useTranslations } from 'next-intl';

import type { Messages } from '@point/i18n';

import { useCountAccess } from '../../lib/counts/access';
import { useProductAccess } from '../../lib/products/access';
import { usePurchaseAccess } from '../../lib/purchases/access';
import { useStockAccess } from '../../lib/stock/access';
import { useSupplierAccess } from '../../lib/suppliers/access';
import { useTransferAccess } from '../../lib/transfers/access';

// The Stock menu (AD-NAV-02 · add-stock-levels-usage design D14 · spec "The Stock menu gains Stock levels,
// Movements and Usage"): one list of screens, read by the rail's Stock module and by the Stock list of the
// More screen (phone). A screen is listed only when it exists and the user may open it (hidden, never
// disabled); with none shown, Stock itself is hidden. The order is the one of AD-NAV-02 (spec "The Stock menu
// gains Stock levels, Movements and Usage"): *Products* (add-product-catalogue — any `product.*` code), *Stock
// levels* and *Movements* (any `stock.*` code), *Purchases* (any `purchase.*` code — add-purchases design D11),
// *Transfers* (add-stock-transfers task 6.1 — any `transfer.*` code), *Stock counts* (add-stock-counts task 6.1 —
// any `stock.*` code, `stock.count` included), *Suppliers* (any `supplier.*` code), *Usage* last (`stock.usage`).
// Each shows on its own, so a user with purchase or transfer codes only still has the Stock menu.

/** The item keys of `stock.nav` — every key but the menu's own title. */
export type StockScreenKey = Exclude<keyof Messages['stock']['nav'], 'title'>;

export interface StockScreen {
  readonly key: StockScreenKey;
  /** Translated. */
  readonly label: string;
  readonly href: string;
}

/** The Stock screens the signed-in user may open, in menu order. */
export function useStockScreens(): readonly StockScreen[] {
  const t = useTranslations('stock.nav');
  const stock = useStockAccess();
  const products = useProductAccess();
  const purchases = usePurchaseAccess();
  const transfers = useTransferAccess();
  const counts = useCountAccess();
  const suppliers = useSupplierAccess();
  return [
    ...(products.any
      ? [{ key: 'products', label: t('products'), href: '/stock/products' } as const]
      : []),
    ...(stock.any
      ? [
          { key: 'levels', label: t('levels'), href: '/stock/levels' } as const,
          { key: 'movements', label: t('movements'), href: '/stock/movements' } as const,
        ]
      : []),
    // *Purchases* is gated by its own codes: a poster with no `stock.*` code sees it alone (AD-NAV-02).
    ...(purchases.any
      ? [{ key: 'purchases', label: t('purchases'), href: '/stock/purchases' } as const]
      : []),
    ...(transfers.any
      ? [{ key: 'transfers', label: t('transfers'), href: '/stock/transfers' } as const]
      : []),
    ...(counts.any ? [{ key: 'counts', label: t('counts'), href: '/stock/counts' } as const] : []),
    ...(suppliers.any
      ? [{ key: 'suppliers', label: t('suppliers'), href: '/stock/suppliers' } as const]
      : []),
    ...(stock.usage ? [{ key: 'usage', label: t('usage'), href: '/stock/usage' } as const] : []),
  ];
}

/** The screen the path belongs to: the most specific address wins. */
export function stockScreenOf(
  screens: readonly StockScreen[],
  pathname: string,
): StockScreen | undefined {
  if (pathname !== '/stock' && !pathname.startsWith('/stock/')) return undefined;
  return screens.find(
    (screen) => pathname === screen.href || pathname.startsWith(`${screen.href}/`),
  );
}
