'use client';

import { useLocale } from 'next-intl';

import { isLocale } from '@point/i18n';
import { type Mmk, formatMoney } from '@point/shared';

/** Whole kyat with the unit of the language (AD-FMT-01): `5,500 Ks` / `5,500 ကျပ်`. */
export function useKyat(): (amount: number) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  return (amount) => formatMoney(BigInt(amount) as Mmk, { locale, profile: 'app' });
}
