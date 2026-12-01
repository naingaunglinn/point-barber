import { ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { type Assignment, assignRole } from './roles.js';
import type { FixturePerson } from './seeded.js';

// add-commission-plans task 1.9 (design D10 · spec-fixtures §3): the test roles of the access matrix. The seed
// Manager and Barber hold no `commission.*` code, so a scenario gives a person one of these roles: "Commission
// editor" (all five codes), "Commission viewer" (`commission.view`) and a role with `commission.assign` only —
// at B1 (a branch-scope holder, who is refused every call) or at company scope.

export const COMMISSION_EDITOR_CODES = [
  'commission.view',
  'commission.create',
  'commission.update',
  'commission.delete',
  'commission.assign',
] as const;
export const COMMISSION_VIEWER_CODES = ['commission.view'] as const;
export const COMMISSION_ASSIGN_CODES = ['commission.assign'] as const;

export type CommissionRoleKind = 'editor' | 'viewer' | 'assign';
export type CommissionRoleScope = 'B1' | 'company';

const ROLES: Record<CommissionRoleKind, { name: string; codes: readonly string[] }> = {
  editor: { name: 'Commission editor', codes: COMMISSION_EDITOR_CODES },
  viewer: { name: 'Commission viewer', codes: COMMISSION_VIEWER_CODES },
  assign: { name: 'Commission assign only', codes: COMMISSION_ASSIGN_CODES },
};

/** Gives `person` the test role of `kind`: for branch B1 or at company scope. Ko Zaw (E003) is the B1 holder. */
export function grantCommissionRole(
  prisma: PrismaService,
  person: FixturePerson,
  kind: CommissionRoleKind,
  scope: CommissionRoleScope = 'company',
): Promise<Assignment> {
  const role = ROLES[kind];
  return assignRole(prisma, {
    name: role.name,
    employeeId: FIXTURE_IDS.employees[person],
    codes: role.codes,
    scope: scope === 'company' ? ScopeType.COMPANY : ScopeType.BRANCHES,
    ...(scope === 'company' ? {} : { branchIds: [FIXTURE_IDS.branches.B1] }),
  });
}
