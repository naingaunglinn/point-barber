import {
  type BranchSummary,
  BranchStatus,
  type EmployeePickDto,
  type Grant,
  type MeResponse,
  type PriceGridDto,
  ScopeType,
  ServicePricingMode,
  ServiceStatus,
  type ServiceDto,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { meOf } from './pos-fixtures';

// add-service-prices — the people and the price grids of the Settings › Prices tests (spec-fixtures §2 / §3):
// U Kyaw Zin is Admin at company scope (the three price codes), Ma Hnin the seed Manager of B3 (`price.view`
// only unless a test ticks more), Ko Zaw the Manager of B1, Ko Aung a Barber of B3 — no price code (D-ROLE-09).
// Haircut at B3 is 8,000 today with Ko Aung's own 10,000, and 9,000 from 06/Oct/2026 (Monday 05/Oct/2026).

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
export const B1 = branch(branches.B1, 'B1', 'ပွိုင့် ၁.၀', 'Point 1.0');
export const B2 = branch(branches.B2, 'B2', 'ပွိုင့် ၂.၀', 'Point 2.0');
export const B3 = branch(branches.B3, 'B3', 'ပွိုင့် ၃.၀', 'Point 3.0');

export const PRICE_PEOPLE: Readonly<
  Record<'kyawZin' | 'hnin' | 'hninUpdate' | 'zaw' | 'aung', MeResponse>
> = {
  kyawZin: meOf({
    grants: ['price.view', 'price.update', 'price.delete'].map(company),
    branches_in_scope: [B1, B2, B3],
  }),
  hnin: meOf({ grants: [at('price.view', branches.B3)] }),
  hninUpdate: meOf({
    grants: [at('price.view', branches.B3), at('price.update', branches.B3)],
  }),
  zaw: meOf({
    grants: [at('price.view', branches.B1)],
    branches_in_scope: [B1],
    assigned_branch_ids: [branches.B1],
  }),
  aung: meOf({ grants: [at('sale.create', branches.B3)] }),
};

const price = (amount: number, extra: object = {}) => ({
  price_amount: amount,
  duration_minutes: null,
  ...extra,
});
export const KO_AUNG = employees.E004;

export const HAIRCUT: ServiceDto = {
  id: services.HAIRCUT,
  category_id: FIXTURE_IDS.serviceCategories.SERVICES,
  name_mm: 'ဆံပင်ညှပ်',
  name_en: 'Haircut',
  pricing_mode: ServicePricingMode.SIMPLE,
  buffer_minutes: 0,
  status: ServiceStatus.ACTIVE,
  show_on_website: true,
  sort_order: 0,
  branch_ids: [branches.B1, branches.B2, branches.B3],
  duration_range: { min: 30, max: 30 },
  archived_at: null,
  updated_at: '2026-09-01T09:00:00+06:30',
  description_mm: null,
  description_en: null,
  public_description_mm: null,
  public_description_en: null,
  image_attachment_id: null,
  image_url: null,
  branches: [
    { branch_id: branches.B1, sold: true, duration_minutes: 30 },
    { branch_id: branches.B2, sold: true, duration_minutes: 30 },
    { branch_id: branches.B3, sold: true, duration_minutes: 30 },
  ],
  options: { groups: [], variants: [] },
};

/** B3 Haircut as of today: 8,000 and Ko Aung 10,000, with 9,000 scheduled from 06/Oct/2026. */
export const GRID_B3_TODAY: PriceGridDto = {
  branch_id: branches.B3,
  location_type: 1,
  as_of: '2026-10-05',
  effective_from: '2026-09-01',
  effective_to: '2026-10-05',
  cells: [price(8000), price(10000, { employee_id: KO_AUNG })],
  scheduled: [
    { effective_from: '2026-10-06', cells: [price(9000), price(10000, { employee_id: KO_AUNG })] },
  ],
};
/** B3 Haircut with nothing scheduled. */
export const GRID_B3_PLAIN: PriceGridDto = { ...GRID_B3_TODAY, effective_to: null, scheduled: [] };
/** The grid effective on 06/Oct/2026 (what the editor starts from). */
export const GRID_B3_TOMORROW: PriceGridDto = {
  ...GRID_B3_TODAY,
  as_of: '2026-10-06',
  effective_from: '2026-10-06',
  effective_to: null,
  cells: [price(9000), price(10000, { employee_id: KO_AUNG })],
  scheduled: [],
};
/** B2 Haircut today: 7,000, no barber price. */
export const GRID_B2_TODAY: PriceGridDto = {
  ...GRID_B3_PLAIN,
  branch_id: branches.B2,
  cells: [price(7000)],
};

const pick = (code: string, id: string, en: string, mm: string): EmployeePickDto => ({
  id,
  employee_code: code,
  name_mm: mm,
  name_en: en,
  photo_url: null,
  display_name: en,
  branch_ids: [branches.B3],
});
/** P1.EMP.09 for B3 on 05/Oct/2026: five employees. */
export const PICKABLE_B3: readonly EmployeePickDto[] = [
  pick('E001', employees.E001, 'U Kyaw Zin', 'ဦးကျော်ဇင်'),
  pick('E002', employees.E002, 'Ma Hnin', 'မနှင်း'),
  pick('E004', employees.E004, 'Ko Aung', 'ကိုအောင်'),
  pick('E005', employees.E005, 'Ko Min', 'ကိုမင်း'),
  pick('E008', employees.E008, 'Ma Thida', 'မသီတာ'),
];
