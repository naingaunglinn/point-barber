import {
  type BranchAssignment,
  type BranchSummary,
  type EmployeeDto,
  type EmployeeListItem,
  type Grant,
  type MeResponse,
  EmployeeStatus,
  ScopeType,
  UserStatus,
  branchAssignmentSchema,
  employeeListItemSchema,
  employeeSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { SUMMARIES } from './branch-fixtures';
import { meOf } from './pos-fixtures';

// add-employee-management — the people of the employee screens' tests (spec-fixtures §2 · design D14): the
// nine fixture employees E001 – E009 as the list of P1.EMP.01 answers them. U Kyaw Zin is Admin at company
// scope (every employee code), Ma Hnin the seed Manager of B3 (`employee.view` and `employee.rating_update`),
// Ko Aung a Barber of B3 with no employee code (D-ROLE-09). Each answer is parsed with the strict response
// schema, so a test never feeds a screen a shape the API cannot answer.

export const EMPLOYEE_IDS = FIXTURE_IDS.employees;

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [SUMMARIES.B3.id],
});

export const ADMIN_CODES = [
  'employee.view',
  'employee.create',
  'employee.update',
  'employee.delete',
  'employee.rating_update',
  'employee.earnings_update',
  'employee.access_update',
  'employee.branch_assign',
] as const;

const meAs = (
  id: string,
  code: string,
  nameMm: string,
  nameEn: string,
  grants: Grant[],
  branches: BranchSummary[],
): MeResponse => {
  const base = meOf();
  return meOf({
    user: { ...base.user, id: id.replace('-8003-', '-8002-') },
    employee: { ...base.employee, id, employee_code: code, name_mm: nameMm, name_en: nameEn },
    grants,
    branches_in_scope: branches,
    assigned_branch_ids: branches.map((branch) => branch.id),
  });
};

export const PEOPLE: Readonly<
  Record<'kyawZin' | 'hnin' | 'editor' | 'aung' | 'documents' | 'viewerB3', MeResponse>
> = {
  kyawZin: meAs(EMPLOYEE_IDS.E001, 'E001', 'ဦးကျော်ဇင်', 'U Kyaw Zin', ADMIN_CODES.map(company), [
    SUMMARIES.B1,
    SUMMARIES.B2,
    SUMMARIES.B3,
  ]),
  hnin: meAs(
    EMPLOYEE_IDS.E002,
    'E002',
    'မနှင်း',
    'Ma Hnin',
    [atB3('employee.view'), atB3('employee.rating_update')],
    [SUMMARIES.B3],
  ),
  /** Ma Hnin with the test role "Staff editor" at B3 (spec-fixtures §12.1): the codes that change an employee. */
  editor: meAs(
    EMPLOYEE_IDS.E002,
    'E002',
    'မနှင်း',
    'Ma Hnin',
    [
      'employee.view',
      'employee.create',
      'employee.update',
      'employee.delete',
      'employee.access_update',
      'employee.branch_assign',
    ].map(atB3),
    [SUMMARIES.B3],
  ),
  aung: meOf({ grants: [atB3('sale.create')] }),
  /** U Kyaw Zin with `employee.documents` at company scope (the Admin seed holds it: add-employee-documents). */
  documents: meAs(
    EMPLOYEE_IDS.E001,
    'E001',
    'ဦးကျော်ဇင်',
    'U Kyaw Zin',
    [...ADMIN_CODES, 'employee.documents'].map(company),
    [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3],
  ),
  /** Ma Hnin with the test role "Document viewer" at B3 (spec-fixtures §12): the private code at branch scope. */
  viewerB3: meAs(
    EMPLOYEE_IDS.E002,
    'E002',
    'မနှင်း',
    'Ma Hnin',
    [atB3('employee.view'), atB3('employee.documents')],
    [SUMMARIES.B3],
  ),
};

const ROLES = {
  admin: { id: '0199a3f2-0000-7000-800c-000000000001', name_mm: 'Admin', name_en: 'Admin' },
  manager: { id: '0199a3f2-0000-7000-800c-000000000002', name_mm: 'Manager', name_en: 'Manager' },
  barber: { id: '0199a3f2-0000-7000-800c-000000000003', name_mm: 'Barber', name_en: 'Barber' },
} as const;

export function listItemOf(overrides: Partial<EmployeeListItem> = {}): EmployeeListItem {
  return employeeListItemSchema.parse({
    id: EMPLOYEE_IDS.E004,
    employee_code: 'E004',
    name_mm: 'ကိုအောင်',
    name_en: 'Ko Aung',
    photo_url: null,
    phone: null,
    status: EmployeeStatus.ACTIVE,
    login_status: UserStatus.ACTIVE,
    branches: [SUMMARIES.B3],
    roles: [ROLES.barber],
    join_date: '2026-09-01',
    ...overrides,
  });
}

/** The nine fixture employees in the order of the list (`name_mm`, the API's default sort). */
export const EMPLOYEES: Readonly<
  Record<
    'E001' | 'E002' | 'E003' | 'E004' | 'E005' | 'E006' | 'E007' | 'E008' | 'E009',
    EmployeeListItem
  >
> = {
  E001: listItemOf({
    id: EMPLOYEE_IDS.E001,
    employee_code: 'E001',
    name_mm: 'ဦးကျော်ဇင်',
    name_en: 'U Kyaw Zin',
    branches: [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3],
    roles: [ROLES.admin],
  }),
  E002: listItemOf({
    id: EMPLOYEE_IDS.E002,
    employee_code: 'E002',
    name_mm: 'မနှင်း',
    name_en: 'Ma Hnin',
    roles: [ROLES.manager],
  }),
  E003: listItemOf({
    id: EMPLOYEE_IDS.E003,
    employee_code: 'E003',
    name_mm: 'ကိုဇော်',
    name_en: 'Ko Zaw',
    branches: [SUMMARIES.B1],
    roles: [ROLES.manager],
  }),
  E004: listItemOf(),
  E005: listItemOf({
    id: EMPLOYEE_IDS.E005,
    employee_code: 'E005',
    name_mm: 'ကိုမင်း',
    name_en: 'Ko Min',
  }),
  E006: listItemOf({
    id: EMPLOYEE_IDS.E006,
    employee_code: 'E006',
    name_mm: 'ကိုထက်',
    name_en: 'Ko Htet',
    branches: [SUMMARIES.B1],
  }),
  E007: listItemOf({
    id: EMPLOYEE_IDS.E007,
    employee_code: 'E007',
    name_mm: 'ကိုသူရ',
    name_en: 'Ko Thura',
    branches: [SUMMARIES.B2],
  }),
  E008: listItemOf({
    id: EMPLOYEE_IDS.E008,
    employee_code: 'E008',
    name_mm: 'မသီတာ',
    name_en: 'Ma Thida',
    login_status: UserStatus.INVITED,
    roles: [],
  }),
  E009: listItemOf({
    id: EMPLOYEE_IDS.E009,
    employee_code: 'E009',
    name_mm: 'ကိုနိုင်',
    name_en: 'Ko Naing',
    status: EmployeeStatus.INACTIVE,
    login_status: UserStatus.DISABLED,
    branches: [],
    roles: [ROLES.barber],
  }),
};

export const ALL_EMPLOYEES: readonly EmployeeListItem[] = Object.values(EMPLOYEES);
/** What Ma Hnin sees: the five people with an active assignment at B3 (P1.EMP.01 · D8). */
export const B3_EMPLOYEES: readonly EmployeeListItem[] = [
  EMPLOYEES.E001,
  EMPLOYEES.E002,
  EMPLOYEES.E004,
  EMPLOYEES.E005,
  EMPLOYEES.E008,
];

/** One branch assignment (P1.EMP.06): from `2026-09-01`, open unless `to` is given. */
export function assignmentOf(
  branch: BranchSummary,
  members: { readonly id?: string; readonly from?: string; readonly to?: string | null } = {},
): BranchAssignment {
  return branchAssignmentSchema.parse({
    id: members.id ?? `0199a3f2-0000-7000-800d-${branch.id.slice(-12)}`,
    branch,
    effective_from: members.from ?? '2026-09-01',
    effective_to: members.to ?? null,
  });
}

/** An employee as P1.EMP.03 answers it; Ko Aung, Barber of B3, Active, unless said otherwise. */
export function employeeOf(overrides: Partial<EmployeeDto> = {}): EmployeeDto {
  const id = overrides.id ?? EMPLOYEE_IDS.E004;
  return employeeSchema.parse({
    id,
    employee_code: 'E004',
    name_mm: 'ကိုအောင်',
    name_en: 'Ko Aung',
    photo_url: null,
    phone: null,
    join_date: '2026-09-01',
    status: EmployeeStatus.ACTIVE,
    internal_notes: null,
    public_profile: false,
    public_specialty_mm: null,
    public_specialty_en: null,
    public_rating: null,
    show_own_earnings: null,
    effective_show_own_earnings: false,
    user: {
      id: id.replace('-8003-', '-8002-'),
      email: 'aung@point.test',
      status: UserStatus.ACTIVE,
      ui_language: null,
      invited_at: '2026-09-01T09:00:00+06:30',
      invite_last_sent_at: null,
      activated_at: '2026-09-02T09:00:00+06:30',
      last_login_at: '2026-10-05T09:02:00+06:30',
      login_locked_until: null,
    },
    branches: [assignmentOf(SUMMARIES.B3)],
    roles: [],
    sessions_count: 0,
    created_at: '2026-09-01T09:00:00+06:30',
    updated_at: '2026-09-01T09:00:00+06:30',
    ...overrides,
  });
}
