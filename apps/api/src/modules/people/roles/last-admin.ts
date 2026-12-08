import { EmployeeStatus } from '@point/shared';

// The one last-admin evaluation (add-role-permission-matrix design D4 · P1-RULE-12 · P1-RULE-14 · reading 5): a company
// admin is an ACTIVE employee with an unrevoked company-scope assignment of a role that is not archived and holds all
// five role codes — the user's status is not read, so an admin who has not signed in yet (INVITED) counts. The change is
// applied to the facts in memory and the two admin sets are compared: the change is refused when it would take the last
// one. Pure: the caller reads the facts with one query and takes `CompanyAdmin.lock` first.

/** The five role codes a company-admin role holds (P1-RULE-12). */
export const ROLE_CODES = [
  'role.view',
  'role.create',
  'role.update',
  'role.delete',
  'role.assign',
] as const;

/** One unrevoked company-scope assignment with what it needs: the employee's status, the role's state and its codes. */
export interface CompanyAssignmentFact {
  readonly assignment_id: string;
  readonly employee_id: string;
  readonly employee_status: number;
  readonly role_id: string;
  readonly role_archived: boolean;
  /** The non-archived codes of the role. */
  readonly codes: readonly string[];
}

export type AdminChange =
  | { readonly kind: 'status'; readonly employeeId: string }
  | { readonly kind: 'revoke'; readonly assignmentId: string }
  | { readonly kind: 'permissions'; readonly roleId: string; readonly codes: readonly string[] }
  | { readonly kind: 'archive'; readonly roleId: string };

/** The employees that are company admins on `facts`, after `change` when one is given. */
export function companyAdmins(
  facts: readonly CompanyAssignmentFact[],
  change?: AdminChange,
): Set<string> {
  const admins = new Set<string>();
  for (const fact of facts) {
    let { codes, role_archived: archived } = fact;
    let active = fact.employee_status === EmployeeStatus.ACTIVE;
    if (change?.kind === 'status' && change.employeeId === fact.employee_id) active = false;
    if (change?.kind === 'revoke' && change.assignmentId === fact.assignment_id) continue;
    if (change?.kind === 'permissions' && change.roleId === fact.role_id) codes = change.codes;
    if (change?.kind === 'archive' && change.roleId === fact.role_id) archived = true;
    if (active && !archived && ROLE_CODES.every((code) => codes.includes(code))) {
      admins.add(fact.employee_id);
    }
  }
  return admins;
}

/** `true` when there is an active company admin now and none after `change` (no admin before: nothing to protect). */
export function wouldLeaveNone(
  facts: readonly CompanyAssignmentFact[],
  change: AdminChange,
): boolean {
  return companyAdmins(facts).size >= 1 && companyAdmins(facts, change).size === 0;
}
