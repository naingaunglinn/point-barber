import {
  type Grant,
  type MeResponse,
  type PermissionDto,
  type RoleDto,
  RoleStatus,
  ScopeType,
  roleSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { SUMMARIES } from '../branch-fixtures';
import { meOf } from '../pos-fixtures';

// add-role-permission-matrix — the people and the answers of the role screens' tests (spec-fixtures §2 · design D11):
// U Kyaw Zin is Admin at company scope (every role code), Ma Hnin the seed Manager of B3 (`role.assign` only — she
// sees the list and the roles read-only), Ko Min holds "Team viewer" (`role.view` at B3), Ko Htet holds "Role
// builder" at B1 only (branch scope: the write codes do not count), Ko Aung is a Barber with no role code. The roles
// are parsed with the strict response schema, so a test never feeds a screen a shape the API cannot answer.

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (summary: { id: string }, code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [summary.id],
});

const ROLE_CODE_LIST = ['role.view', 'role.create', 'role.update', 'role.delete', 'role.assign'];

const meAs = (
  code: keyof typeof FIXTURE_IDS.employees,
  nameEn: string,
  grants: Grant[],
): MeResponse => {
  const base = meOf();
  const id = FIXTURE_IDS.employees[code];
  return meOf({
    user: { ...base.user, id: id.replace('-8003-', '-8002-') },
    employee: { ...base.employee, id, employee_code: code, name_mm: nameEn, name_en: nameEn },
    grants,
    branches_in_scope: [SUMMARIES.B3],
    assigned_branch_ids: [SUMMARIES.B3.id],
  });
};

export const ROLE_PEOPLE = {
  kyawZin: meAs('E001', 'U Kyaw Zin', ROLE_CODE_LIST.map(company)),
  hnin: meAs('E002', 'Ma Hnin', [at(SUMMARIES.B3, 'role.assign')]),
  min: meAs('E005', 'Ko Min', [at(SUMMARIES.B3, 'role.view')]),
  htet: meAs(
    'E006',
    'Ko Htet',
    ROLE_CODE_LIST.map((code) => at(SUMMARIES.B1, code)),
  ),
  aung: meOf({ grants: [at(SUMMARIES.B3, 'sale.create')] }),
} as const;

const ROLE_IDS = {
  admin: '0199a3f2-0000-7000-800c-000000000001',
  manager: '0199a3f2-0000-7000-800c-000000000002',
  barber: '0199a3f2-0000-7000-800c-000000000003',
  cashier: '0199a3f2-0000-7000-800c-000000000004',
} as const;

const STAMP = '2026-10-05T09:30:00.000+06:30';

export function roleOf(overrides: Partial<RoleDto> = {}): RoleDto {
  return roleSchema.parse({
    id: ROLE_IDS.manager,
    name_mm: 'Manager',
    name_en: 'Manager',
    description_mm: null,
    description_en: null,
    status: RoleStatus.ACTIVE,
    permission_codes: [],
    active_assignments: 0,
    archived_at: null,
    updated_at: STAMP,
    ...overrides,
  });
}

/** The matrix test catalogue's codes (the 21 of API Part 1 §10) a role holds: Admin all, Manager six, Barber none here. */
export const MANAGER_CODES = [
  'employee.view',
  'employee.rating_update',
  'role.assign',
  'branch.view',
  'company.view',
  'settings.view',
];

const crud = (
  module: string,
  actions: readonly string[] = ['view', 'create', 'update', 'delete'],
) =>
  actions.map((action): PermissionDto => ({
    code: `${module}.${action}`,
    module,
    action,
    kind: 'crud',
    level: module === 'employee' ? 'branch' : 'company',
    description: null,
  }));
const special = (
  module: string,
  action: string,
  level: PermissionDto['level'] = 'branch',
): PermissionDto => ({
  code: `${module}.${action}`,
  module,
  action,
  kind: 'special',
  level,
  description: null,
});

/** The matrix test catalogue: the 21 codes of API Part 1 §10 plus `employee.documents`. */
export const PERMISSIONS: readonly PermissionDto[] = [
  ...crud('branch'),
  ...crud('company', ['view', 'update']),
  ...crud('employee'),
  special('employee', 'rating_update'),
  special('employee', 'earnings_update'),
  special('employee', 'access_update'),
  special('employee', 'branch_assign'),
  special('employee', 'documents', 'private'),
  ...crud('role'),
  special('role', 'assign'),
  ...crud('settings', ['view', 'update']),
];

export const ROLES: Readonly<Record<'admin' | 'manager' | 'barber' | 'cashier', RoleDto>> = {
  admin: roleOf({
    id: ROLE_IDS.admin,
    name_mm: 'Admin',
    name_en: 'Admin',
    permission_codes: PERMISSIONS.map((permission) => permission.code),
    active_assignments: 1,
  }),
  manager: roleOf({ permission_codes: MANAGER_CODES, active_assignments: 2 }),
  barber: roleOf({
    id: ROLE_IDS.barber,
    name_mm: 'Barber',
    name_en: 'Barber',
    active_assignments: 5,
  }),
  cashier: roleOf({
    id: ROLE_IDS.cashier,
    name_mm: 'Cashier',
    name_en: 'Cashier',
    status: RoleStatus.INACTIVE,
    archived_at: '2026-10-04T10:00:00.000+06:30',
  }),
};
