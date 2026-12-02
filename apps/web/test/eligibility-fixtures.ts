import {
  type BranchSummary,
  BranchStatus,
  type Grant,
  type MeResponse,
  ScopeType,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { meOf } from './pos-fixtures';

// add-service-eligibility — the people and the matrix of the Settings › Eligibility tests (spec-fixtures §2 /
// §3): U Kyaw Zin is Admin at company scope (both codes), Ma Hnin the seed Manager of B3 (both codes for B3),
// Ko Zaw the Manager of B1, Ko Aung a Barber of B3 — no eligibility code (D-ROLE-09). The matrix is the
// P2.ELG.01 answer for B3 on Monday 05/Oct/2026 (spec "B3 today").

const { branches, employees, services } = FIXTURE_IDS;
const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});

const branch = (id: string, code: string, name_mm: string, name_en: string): BranchSummary => ({
  id,
  code,
  name_mm,
  name_en,
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
});
const B1 = branch(branches.B1, 'B1', 'ပွိုင့် ၁.၀', 'Point 1.0');
const B2 = branch(branches.B2, 'B2', 'ပွိုင့် ၂.၀', 'Point 2.0');
const B3 = branch(branches.B3, 'B3', 'ပွိုင့် ၃.၀', 'Point 3.0');

export const ELIGIBILITY_PEOPLE: Readonly<
  Record<'kyawZin' | 'hnin' | 'viewer' | 'zaw' | 'aung', MeResponse>
> = {
  kyawZin: meOf({
    grants: ['eligibility.view', 'eligibility.update'].map(company),
    branches_in_scope: [B1, B2, B3],
  }),
  hnin: meOf({
    grants: [at('eligibility.view', branches.B3), at('eligibility.update', branches.B3)],
  }),
  /** `eligibility.view` for B3 only: the ticks are marks. */
  viewer: meOf({ grants: [at('eligibility.view', branches.B3)] }),
  zaw: meOf({
    grants: [at('eligibility.view', branches.B1), at('eligibility.update', branches.B1)],
    branches_in_scope: [B1],
    assigned_branch_ids: [branches.B1],
  }),
  aung: meOf({ grants: [at('sale.create', branches.B3), at('sale.late_entry', branches.B3)] }),
};

const cell = (employee: string, service: string) => ({
  employee_id: employee,
  branch_id: branches.B3,
  service_id: service,
  home_allowed: false,
  effective_from: '2026-09-01',
  effective_to: null,
});
const row = (employee: string) =>
  [services.HAIRCUT, services.SHAVE, services.HAIR_WASH].map((service) => cell(employee, service));

/** Spec "B3 today": 5 employees (by code), 3 services, 6 cells — Ko Aung and Ko Min, from 01/Sep/2026. */
export const ELIGIBILITY_MATRIX_B3 = {
  branch_id: branches.B3,
  as_of: '2026-10-05',
  employees: [
    { employee_id: employees.E001, display_name: 'U Kyaw Zin' },
    { employee_id: employees.E002, display_name: 'Ma Hnin' },
    { employee_id: employees.E004, display_name: 'Ko Aung' },
    { employee_id: employees.E005, display_name: 'Ko Min' },
    { employee_id: employees.E008, display_name: 'Ma Thida' },
  ],
  services: [
    { service_id: services.HAIRCUT, name_mm: 'ဆံပင်ညှပ်', name_en: 'Haircut' },
    { service_id: services.SHAVE, name_mm: 'မုတ်ဆိတ်ရိတ်', name_en: 'Shave' },
    { service_id: services.HAIR_WASH, name_mm: 'ဆံပင်လျှော်', name_en: 'Hair wash' },
  ],
  cells: [...row(employees.E004), ...row(employees.E005)],
};
