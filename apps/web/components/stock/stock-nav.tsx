'use client';

import { useTranslations } from 'next-intl';

import type { Messages } from '@point/i18n';

import { usePurchaseAccess } from '../../lib/purchases/access';
import { useStockAccess } from '../../lib/stock/access';

// The Stock menu (AD-NAV-02 · add-stock-levels-usage design D14 · spec "The Stock menu gains Stock levels,
// Movements and Usage"): one list of screens, read by the rail's Stock module and by the Stock list of the
// More screen (phone). A screen is listed only when it exists and the user may open it (hidden, never
// disabled); with none shown, Stock itself is hidden. This part has *Stock levels* and *Purchases* (any
// `purchase.*` code — add-purchases design D11); *Movements* and *Usage* come with part B2, *Products*,
// *Transfers*, *Stock counts* and *Suppliers* with theirs, in the AD-NAV-02 order.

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
  const access = useStockAccess();
  const purchases = usePurchaseAccess();
  const screens: StockScreen[] = [];
  if (access.any) screens.push({ key: 'levels', label: t('levels'), href: '/stock/levels' });
  // *Purchases* is gated by its own codes: a poster with no `stock.*` code sees it alone (AD-NAV-02).
  if (purchases.any) {
    screens.push({ key: 'purchases', label: t('purchases'), href: '/stock/purchases' });
  }
  return screens;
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
