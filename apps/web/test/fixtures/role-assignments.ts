import {
  type Grant,
  type MeResponse,
  type RoleAssignmentDto,
  type RoleDto,
  ScopeType,
  roleAssignmentSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { SUMMARIES } from '../branch-fixtures';
import { meOf } from '../pos-fixtures';
import { MANAGER_CODES, ROLES, roleOf } from './roles';

// add-role-permission-matrix — the Roles tab's people and answers (spec-fixtures §2 / §12 · design D9): U Kyaw Zin
// the Admin at company scope; Ma Hnin the seed Manager of B3; Ma Hnin with the test role "Assigner" (`role.assign`
// at B1 and B3, `employee.view` and `branch.view` at B3 only); the roles of the picker with their codes. Ko Aung
// and Ko Min hold Barber at B3. Every assignment is parsed with the strict response schema.

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (branches: readonly { id: string }[], code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: branches.map(({ id }) => id),
});

const ROLE_CODE_LIST = ['role.view', 'role.create', 'role.update', 'role.delete', 'role.assign'];

const meAs = (
  employee: keyof typeof FIXTURE_IDS.employees,
  nameEn: string,
  grants: Grant[],
  branches: (typeof SUMMARIES)[keyof typeof SUMMARIES][],
): MeResponse => {
  const base = meOf();
  const id = FIXTURE_IDS.employees[employee];
  return meOf({
    user: { ...base.user, id: id.replace('-8003-', '-8002-') },
    employee: { ...base.employee, id, employee_code: employee, name_mm: nameEn, name_en: nameEn },
    grants,
    branches_in_scope: branches,
    assigned_branch_ids: branches.map((branch) => branch.id),
  });
};

export const ASSIGN_PEOPLE = {
  /** The Admin: the five role codes and `employee.view` at company scope. */
  kyawZin: meAs(
    'E001',
    'U Kyaw Zin',
    [...ROLE_CODE_LIST, 'employee.view', 'branch.view'].map(company),
    [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3],
  ),
  /** The seed Manager of B3. */
  hnin: meAs(
    'E002',
    'Ma Hnin',
    MANAGER_CODES.map((code) => at([SUMMARIES.B3], code)),
    [SUMMARIES.B3],
  ),
  /** Ma Hnin with the test role "Assigner": `role.assign` at B1 and B3, the codes of "Team viewer" at B3 only. */
  assigner: meAs(
    'E002',
    'Ma Hnin',
    [
      at([SUMMARIES.B1, SUMMARIES.B3], 'role.assign'),
      at([SUMMARIES.B3], 'employee.view'),
      at([SUMMARIES.B3], 'branch.view'),
    ],
    [SUMMARIES.B1, SUMMARIES.B3],
  ),
  /** A Barber with no role code. */
  aung: meAs('E004', 'Ko Aung', [at([SUMMARIES.B3], 'sale.create')], [SUMMARIES.B3]),
} as const;

const IDS = {
  teamViewer: '0199a3f2-0000-7000-800c-000000000005',
  companyEditor: '0199a3f2-0000-7000-800c-000000000006',
} as const;

/** The non-archived roles of P1.RL.01 as the picker reads them. */
export const PICKER_ROLES: readonly RoleDto[] = [
  roleOf({
    ...ROLES.admin,
    permission_codes: [...ROLE_CODE_LIST, 'employee.view', 'branch.view', 'company.update'],
  }),
  ROLES.manager,
  ROLES.barber,
  roleOf({
    id: IDS.teamViewer,
    name_mm: 'Team viewer',
    name_en: 'Team viewer',
    permission_codes: ['employee.view', 'branch.view'],
  }),
  roleOf({
    id: IDS.companyEditor,
    name_mm: 'Company editor',
    name_en: 'Company editor',
    permission_codes: ['company.view', 'company.update'],
  }),
];

export const PICKED = {
  admin: PICKER_ROLES[0] as RoleDto,
  manager: PICKER_ROLES[1] as RoleDto,
  barber: PICKER_ROLES[2] as RoleDto,
  teamViewer: PICKER_ROLES[3] as RoleDto,
  companyEditor: PICKER_ROLES[4] as RoleDto,
};

/** One assignment (P1.EMP.10): Barber at B3 from `2026-09-01` unless said otherwise. */
export function assignmentOf(
  role: RoleDto,
  members: {
    readonly id?: string;
    readonly scope?: 'company' | readonly { id: string }[];
    readonly assigned_at?: string;
    readonly revoked_at?: string | null;
  } = {},
): RoleAssignmentDto {
  const scope = members.scope ?? [SUMMARIES.B3];
  return roleAssignmentSchema.parse({
    id: members.id ?? `0199a3f2-0000-7000-800e-${role.id.slice(-12)}`,
    role: { id: role.id, name_mm: role.name_mm, name_en: role.name_en },
    scope_type: scope === 'company' ? ScopeType.COMPANY : ScopeType.BRANCHES,
    branch_ids: scope === 'company' ? [] : scope.map(({ id }) => id),
    assigned_at: members.assigned_at ?? '2026-09-01T09:00:00.000+06:30',
    revoked_at: members.revoked_at ?? null,
  });
}
