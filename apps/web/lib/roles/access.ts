'use client';

import { useCan } from '../session/grants';

// add-role-permission-matrix — who reaches what on Team › Roles (AD-NAV-02 · AD-PERM-02 · AD-PERM-03 · API-PERM-07 ·
// design D9): the five `role.*` codes. "Any code of the module" opens the menu item and the list (ADR-011 #4); the
// writes are company master (P1-RULE-13), so a control that writes is shown only for a company-scope grant. The
// screens never show a control the API refuses; the API checks every request.

/** The five codes of module `role` (permissions.json). */
export const ROLE_CODES = [
  'role.view',
  'role.create',
  'role.update',
  'role.delete',
  'role.assign',
] as const;

/** Any `role.*` code at any scope — the rail is built above the branch context, so this needs the grants only. */
export function useHasRoleCode(): boolean {
  const can = useCan();
  return ROLE_CODES.some((code) => can(code));
}

export interface RoleAccess {
  /** Any `role.*` code: the item, the list and a role's page. */
  readonly any: boolean;
  /** `role.create` at company scope: *New role*. */
  readonly create: boolean;
  /** `role.update` at company scope: the editor's boxes, *Select all* and *Save*. */
  readonly update: boolean;
  /** `role.delete` at company scope: *Archive*. */
  readonly archive: boolean;
}

export function useRoleAccess(): RoleAccess {
  const can = useCan();
  return {
    any: ROLE_CODES.some((code) => can(code)),
    create: can('role.create', { level: 'company' }),
    update: can('role.update', { level: 'company' }),
    archive: can('role.delete', { level: 'company' }),
  };
}
