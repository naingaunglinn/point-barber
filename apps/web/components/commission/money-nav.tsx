'use client';

import { useTranslations } from 'next-intl';

import type { Messages } from '@point/i18n';

import { useHasCommissionCode } from '../../lib/commission/access';

// The Money menu (AD-NAV-02 · add-commission-plans design D9 · spec "The Money menu shows Commission plans only
// to a holder of a commission code at company scope"): one list of screens, read by the rail's Money module
// and by the Money list of the More screen (phone). A screen is listed only when it exists and the user may
// open it (hidden, never disabled, AD-PERM-02); with none shown, Money itself is hidden. The commission codes
// are private (P5-RULE-01), so a branch-scope holder gets no item. Other Money screens (Daily closing, Cash
// out, Expenses, P&L) join this list with their changes.

/** The item keys of `money.nav` — every key but the menu's own title. */
export type MoneyScreenKey = Exclude<keyof Messages['money']['nav'], 'title'>;

export interface MoneyScreen {
  readonly key: MoneyScreenKey;
  /** Translated. */
  readonly label: string;
  readonly href: string;
}

/** The Money screens the signed-in user may open, in menu order. */
export function useMoneyScreens(): readonly MoneyScreen[] {
  const t = useTranslations('money.nav');
  const commission = useHasCommissionCode();
  return commission
    ? [
        {
          key: 'commission_plans',
          label: t('commission_plans'),
          href: '/finance/commission-plans',
        } as const,
      ]
    : [];
}

/** The screen the path belongs to: the most specific address wins. */
export function moneyScreenOf(
  screens: readonly MoneyScreen[],
  pathname: string,
): MoneyScreen | undefined {
  return screens.find(
    (screen) => pathname === screen.href || pathname.startsWith(`${screen.href}/`),
  );
}
