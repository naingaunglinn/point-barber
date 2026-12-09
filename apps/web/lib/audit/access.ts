'use client';

import { ScopeType } from '@point/shared';

import { useCan, useGrantsMe } from '../session/grants';
import { useMe } from '../session/use-me';

// Who reaches the audit log (add-audit-log-screen design D8 · AD-PERM-02 · AD-PERM-03 · P8-RULE-01): any
// `audit.view` assignment opens *Settings › Audit log*; the branch picker lists the branches of the user's
// scope narrowed to those `audit.view` reaches, and offers *All branches* only with company scope (AD-NAV-04).
// The API checks every request; the page only hides what it would refuse.

export interface AuditAccess {
  /** `audit.view` at any scope: the menu item, the screen and the *Activity* entries. */
  readonly any: boolean;
  /** `audit.view` for the whole company: *All branches* in the branch picker. */
  readonly company: boolean;
  /** The branches the picker offers. */
  readonly branches: readonly {
    readonly id: string;
    readonly name_mm: string;
    readonly name_en: string | null;
  }[];
}

export function useAuditAccess(): AuditAccess {
  const can = useCan();
  const me = useMe().data;
  const company = useGrantsMe().grants.some(
    (grant) => grant.code === 'audit.view' && grant.scope_type === ScopeType.COMPANY,
  );
  const inScope = me?.branches_in_scope ?? [];
  return {
    any: can('audit.view'),
    company,
    branches: company
      ? inScope
      : inScope.filter((branch) => can('audit.view', { branchId: branch.id })),
  };
}
