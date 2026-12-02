'use client';

import { useLocale } from 'next-intl';

import { isLocale } from '@point/i18n';
import {
  type BranchSummary,
  type Instant,
  type Mmk,
  type MeResponse,
  formatDate,
  formatMoney,
  formatTime,
  localized,
} from '@point/shared';
import { useFormat } from '@point/ui';

// The words the purchase screens put into sentences (D-PLT-04 · D-PLT-05): money and times only through the shared
// formatters, a branch by its name. A branch outside the user's scope has no name here (the API gives its id only).

export interface PurchaseFormatters {
  readonly money: (amount: Mmk) => string;
  readonly time: (instant: Instant) => string;
  readonly date: (value: string) => string;
  /** The name of a branch in the user's scope, else undefined. */
  readonly branchName: (id: string) => string | undefined;
}

export function usePurchaseFormatters(
  branches: MeResponse['branches_in_scope'] | readonly BranchSummary[],
): PurchaseFormatters {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const format = useFormat('purchases');
  return {
    money: (amount) => formatMoney(amount, { locale: format.locale, profile: format.profile }),
    time: (instant) => formatTime(instant, { locale: format.locale }),
    date: (value) => formatDate(value, { locale: format.locale }),
    branchName: (id) => {
      const branch = branches.find((candidate) => candidate.id === id);
      return branch === undefined ? undefined : localized(branch, 'name', locale);
    },
  };
}
