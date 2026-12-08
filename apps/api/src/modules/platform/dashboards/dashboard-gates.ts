import type { DashboardGate } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';

// The gate of a tile, card or approval type, resolved against the caller's grants (add-dashboards task 1.3 ·
// design D3 · P8-RULE-01 · API-PERM-03 / 07 · AD-NAV-04). `branchesOf` = the caller's branches of the code (every
// active branch for a company-scope grant), narrowed by `branch_id` when given. An empty answer leaves the entry out
// (no error — a branch outside the grant is simply not shown). A `company` gate (a private code, jobs) needs a
// company-scope assignment of the code; a branch-scope one reaches nothing.

/** The caller holds the gate at some scope — what the approval counts and the home variant ask. */
export function holdsGate(gate: DashboardGate, grants: GrantSet): boolean {
  if (gate.company) {
    return 'code' in gate ? grants.isCompany(gate.code) : grants.isCompanyInModule(gate.module);
  }
  return 'code' in gate ? grants.has(gate.code) : grants.anyOf(gate.module);
}

/** The branches the gate reaches for the caller, in the order of `all`, narrowed to `requested` when given. */
export function branchesOf(
  gate: DashboardGate,
  grants: GrantSet,
  all: readonly string[],
  requested?: string,
): string[] {
  if (!holdsGate(gate, grants)) return [];
  const scope = 'code' in gate ? grants.branches(gate.code) : grants.branchesOfModule(gate.module);
  const reached = scope.all ? [...all] : all.filter((id) => scope.branchIds.has(id));
  return requested === undefined ? reached : reached.filter((id) => id === requested);
}
