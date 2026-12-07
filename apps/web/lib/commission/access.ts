'use client';

import { useCan } from '../session/grants';

// add-commission-plans — who reaches what on Money › Commission plans (AD-PAY-04 · AD-PERM-02 · AD-PERM-03 ·
// P5-RULE-01 · design D9): the five `commission.*` codes are *private* (level `private`), so `can()` is true
// only for a grant at company scope — a branch-scope holder (Ko Zaw's role at B1) sees nothing, as the API
// answers him 403 `company_scope_required`. The screens never show a control the API refuses.

export const COMMISSION_CODES = [
  'commission.view',
  'commission.create',
  'commission.update',
  'commission.delete',
  'commission.assign',
] as const;

export interface CommissionAccess {
  /** Any `commission.*` code at company scope: the menu item, the list and a plan's page. */
  readonly any: boolean;
  /** `commission.create`: *New plan* and the new-version action. */
  readonly create: boolean;
  /** `commission.update`: the plan form; otherwise the values as text. */
  readonly update: boolean;
  /** `commission.delete`: archive and restore. */
  readonly archive: boolean;
}

/** Any `commission.*` code at company scope — the rail is built above the branch context. */
export function useHasCommissionCode(): boolean {
  const can = useCan();
  return COMMISSION_CODES.some((code) => can(code));
}

export function useCommissionAccess(): CommissionAccess {
  const can = useCan();
  return {
    any: COMMISSION_CODES.some((code) => can(code)),
    create: can('commission.create'),
    update: can('commission.update'),
    archive: can('commission.delete'),
  };
}
