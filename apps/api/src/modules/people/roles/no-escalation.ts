import { ScopeType } from '@point/shared';

// The no-escalation rule (P1-RULE-12 · ADR-011 #6a · D-ROLE-04 · add-role-permission-matrix design D3): a
// caller who is not a company admin gives away only what they hold. Pure — the caller's grants and
// admin flag are read once per request and passed in, so the table-driven unit test needs no database.

/** What `NoEscalation` asks of the caller's `GrantSet`. */
export interface CallerGrants {
  has(code: string): boolean;
  isCompany(code: string): boolean;
  covers(code: string, branchId: string): boolean;
}

export interface Caller {
  readonly isCompanyAdmin: boolean;
  readonly grants: CallerGrants;
}

/** The scope of an assignment (P1.EMP.11): the whole company, or the listed branches. */
export type GrantTarget =
  | { readonly scope_type: typeof ScopeType.COMPANY }
  | { readonly scope_type: typeof ScopeType.BRANCHES; readonly branch_ids: readonly string[] };

export const NoEscalation = {
  /**
   * An assignment: for **each** code the union of the caller's grants of it must cover the target — a
   * company-scope grant for scope 1, every branch for scope 2 (reading 1). A company admin is exempt.
   */
  canGrant(caller: Caller, codes: readonly string[], target: GrantTarget): boolean {
    if (caller.isCompanyAdmin) return true;
    return codes.every((code) =>
      target.scope_type === ScopeType.COMPANY
        ? caller.grants.isCompany(code)
        : target.branch_ids.every((branchId) => caller.grants.covers(code, branchId)),
    );
  },

  /**
   * A role (create, set replacement — the **added** codes only): a role has no scope, so "holds" is any
   * unrevoked assignment, at any scope, of a role with the code; the scope is tested again on assign.
   */
  canPutInRole(caller: Caller, codes: readonly string[]): boolean {
    if (caller.isCompanyAdmin) return true;
    return codes.every((code) => caller.grants.has(code));
  },
};
