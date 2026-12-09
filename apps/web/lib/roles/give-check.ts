import { type BranchView, type GrantView, ScopeType, isPrivateCode } from '@point/shared';

import { ROLE_CODES } from './access';

// What the caller may give of a role (add-role-permission-matrix spec "The assignment dialog offers only what the
// caller may give" · AD-PERM-02 · AD-PERM-04 · P1-RULE-12 · design D3 / D9): the client's copy of the API's
// no-escalation union check, over the `/me` grants and a role's `permission_codes` (P1.RL.01). It only shapes
// the pickers — the API checks every assignment again, and its answer decides. A company admin (the five `role.*`
// codes at company scope — the API's test reads one role that holds all five, and the two agree for every
// built-in setup) gives every role everywhere; anyone else gives a role only where, for every code of it and for
// `role.assign` itself, the union of their grants covers the scope: a company-scope grant for the whole company,
// each ticked branch for branches. A branch-scope grant of a private code reaches nothing (ADR-012 A1-1).

const ASSIGN = 'role.assign';

type Grants = readonly Pick<GrantView, 'code' | 'scope_type' | 'branch_ids'>[];

const holds = (grants: Grants, code: string): Grants =>
  grants.filter((grant) => grant.code === code);

/** The caller holds `code` at company scope. */
const isCompany = (grants: Grants, code: string): boolean =>
  holds(grants, code).some((grant) => grant.scope_type === ScopeType.COMPANY);

/** The caller's grants of `code` cover `branchId` (company scope, or a listed branch — never for a private code). */
const covers = (grants: Grants, code: string, branchId: string): boolean =>
  isPrivateCode(code)
    ? isCompany(grants, code)
    : holds(grants, code).some(
        (grant) => grant.scope_type === ScopeType.COMPANY || grant.branch_ids.includes(branchId),
      );

/** All five `role.*` codes at company scope — what the company admin's role gives (P1-RULE-12). */
export const isCompanyAdmin = (grants: Grants): boolean =>
  ROLE_CODES.every((code) => isCompany(grants, code));

/** What of a role the caller may give: the whole company, and the branches. */
export interface GivableScope {
  readonly company: boolean;
  /** The ids of the active branches (in the order given) the role may be given at. */
  readonly branchIds: readonly string[];
}

export function givableScope(
  grants: Grants,
  codes: readonly string[],
  branches: readonly Pick<BranchView, 'id'>[],
): GivableScope {
  if (isCompanyAdmin(grants)) return { company: true, branchIds: branches.map(({ id }) => id) };
  return {
    company: [ASSIGN, ...codes].every((code) => isCompany(grants, code)),
    branchIds: branches
      .filter(({ id }) => [ASSIGN, ...codes].every((code) => covers(grants, code, id)))
      .map(({ id }) => id),
  };
}

/** A role is offered when at least one scope may be given. */
export const isGivable = (scope: GivableScope): boolean =>
  scope.company || scope.branchIds.length > 0;

/**
 * The caller may revoke this assignment (spec "The employee page has a Roles tab with one row per assignment" ·
 * AD-PERM-02 · P1-RULE-13): `role.assign` over the assignment's own scope — company scope for a company
 * assignment, every branch of it for a branch one. Revoking asks no "hold the codes" check (RM1 = A).
 */
export function canRevokeAssignment(
  grants: Grants,
  assignment: { readonly scope_type: number; readonly branch_ids: readonly string[] },
): boolean {
  if (assignment.scope_type === ScopeType.COMPANY) return isCompany(grants, ASSIGN);
  return assignment.branch_ids.every((id) => covers(grants, ASSIGN, id));
}
