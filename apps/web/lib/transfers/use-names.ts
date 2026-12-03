'use client';

import { useLocale } from 'next-intl';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';

import { useBranches } from '../branches/queries';
import { useMe } from '../session/use-me';

const NOTHING = '–';

/**
 * The name of a branch in the UI language, for a route ("Point 1.0 → Point 3.0"): P1.BR.01 lists every branch
 * of the company, so the other end of a transfer is named even where it is outside the caller's scope; the
 * `/me` branches answer until the list has loaded.
 */
export function useBranchName(): (branchId: string) => string {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const all = useBranches().data;
  const mine = useMe().data?.branches_in_scope;
  return (branchId) => {
    const branch = all?.find((b) => b.id === branchId) ?? mine?.find((b) => b.id === branchId);
    return branch === undefined ? NOTHING : localized(branch, 'name', locale);
  };
}
