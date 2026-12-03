'use client';

import { useTranslations } from 'next-intl';

import type { Messages } from '@point/i18n';

import { useCountAccess } from '../../lib/counts/access';
import { useStockAccess } from '../../lib/stock/access';
import { useTransferAccess } from '../../lib/transfers/access';

// The Stock menu (AD-NAV-02 · add-stock-levels-usage design D14 · spec "The Stock menu gains Stock levels,
// Movements and Usage"): one list of screens, read by the rail's Stock module and by the Stock list of the
// More screen (phone). A screen is listed only when it exists and the user may open it (hidden, never
// disabled); with none shown, Stock itself is hidden. *Stock levels* shows with any `stock.*` code and
// *Transfers* (add-stock-transfers task 6.1 · AD-NAV-02 — after *Purchases*, before *Stock counts*) with any
// `transfer.*` code, each on its own, so a user with transfer codes only still has the Stock menu. *Stock counts*
// (add-stock-counts task 6.1 · AD-NAV-02 — after *Transfers*) shows with any `stock.*` code. *Movements*
// and *Usage* come with part B2, *Products*, *Purchases*, *Stock counts* and *Suppliers* with theirs.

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
  const transfers = useTransferAccess();
  const counts = useCountAccess();
  return [
    ...(access.any ? [{ key: 'levels' as const, label: t('levels'), href: '/stock/levels' }] : []),
    ...(transfers.any
      ? [{ key: 'transfers' as const, label: t('transfers'), href: '/stock/transfers' }]
      : []),
    ...(counts.any ? [{ key: 'counts' as const, label: t('counts'), href: '/stock/counts' }] : []),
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
