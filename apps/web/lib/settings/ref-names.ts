'use client';

import { useLocale } from 'next-intl';

import { isLocale } from '@point/i18n';
import { isSettingKey, localized, settingEntry } from '@point/shared';

import { useAdjustmentReasons } from '../stock/queries';

/**
 * The names a `ref:` key's value is shown by (add-product-lines task 7.5): the ACTIVE adjustment reasons by
 * id, in the user's language. Empty for any other key, which loads nothing.
 */
export function useRefNames(key: string): ReadonlyMap<string, string> | undefined {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const reasons = useAdjustmentReasons(
    isSettingKey(key) && settingEntry(key).type === 'ref:stock_adjustment_reasons',
  );
  if (reasons.data === undefined) return undefined;
  return new Map(reasons.data.map((reason) => [reason.id, localized(reason, 'name', locale)]));
}
