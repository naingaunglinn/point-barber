'use client';

import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import { ScopeType, localized } from '@point/shared';
import { ALL_BRANCHES, BranchSwitcher, DataText, useFormat } from '@point/ui';

import { useBranch } from '../../lib/session/branch';
import { useGrantsMe } from '../../lib/session/grants';
import { useMe } from '../../lib/session/use-me';

// Home's branch dropdown (add-dashboards design D6 · AD-NAV-04 · owner DS3 ★): the branches in the caller's scope only and
// *All branches* only for a company-scope user. It is the signed-in area's one branch choice (the same `BranchSwitcher`,
// the same device storage and `?branch=<code>`), so Home and the app bar never disagree. With one branch in scope there is
// nothing to choose: the branch is shown as a label.
export function BranchDropdown() {
  const t = useTranslations('dashboard.branch');
  const { locale } = useFormat('BranchDropdown');
  const { branchId, setBranchId } = useBranch();
  const { grants, branches_in_scope: branches } = useGrantsMe();
  const userId = useMe().data?.user.id;
  const pathname = usePathname();
  const [only] = branches;
  // The address always names the branch Home shows (`?branch=B3`, `all`), so a copied link opens the same view (DS3).
  const code =
    branchId === ALL_BRANCHES ? ALL_BRANCHES : branches.find((b) => b.id === branchId)?.code;
  useEffect(() => {
    if (code === undefined) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('branch') === code) return;
    params.set('branch', code);
    window.history.replaceState(
      null,
      '',
      `${pathname}?${params.toString()}${window.location.hash}`,
    );
  }, [code, pathname]);
  if (only !== undefined && branches.length === 1) {
    return (
      <p data-testid="home-branch" className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">{t('label')}</span>
        <DataText>{localized(only, 'name', locale)}</DataText>
      </p>
    );
  }
  if (userId === undefined) return null;
  return (
    <div data-testid="home-branch">
      <BranchSwitcher
        branches={branches}
        value={branchId}
        userId={userId}
        allowAll={grants.some((grant) => grant.scope_type === ScopeType.COMPANY)}
        onChange={setBranchId}
      />
    </div>
  );
}
