import {
  type Grant,
  type MeResponse,
  type ServiceCategoryDto,
  type ServiceDto,
  type ServiceListItemDto,
  BranchStatus,
  ScopeType,
  ServiceStatus,
  serviceCategorySchema,
  serviceSchema,
  serviceListItemSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { meOf } from './pos-fixtures';

// add-service-catalogue — the people and services of the Settings › Services & categories tests
// (spec-fixtures §2 / §10): U Kyaw Zin is Admin at company scope (the four service codes), Ma Hnin the seed
// Manager of B3 (service.view, service.update at B3) and Ko Aung a Barber of B3 with no service code
// (D-ROLE-09). Each service is parsed with the strict response schema.

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [FIXTURE_IDS.branches.B3],
});

const branch = (id: string, code: string) => ({
  id,
  code,
  name_mm: code,
  name_en: code,
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
});
const BRANCHES = [
  branch(FIXTURE_IDS.branches.B1, 'B1'),
  branch(FIXTURE_IDS.branches.B2, 'B2'),
  branch(FIXTURE_IDS.branches.B3, 'B3'),
];

export const SERVICE_PEOPLE: Readonly<Record<'kyawZin' | 'hnin' | 'aung', MeResponse>> = {
  kyawZin: meOf({
    grants: ['service.view', 'service.create', 'service.update', 'service.delete'].map(company),
    branches_in_scope: BRANCHES,
  }),
  hnin: meOf({ grants: [atB3('service.view'), atB3('service.update')] }),
  aung: meOf({ grants: [atB3('sale.create')] }),
};

export const CATEGORY: ServiceCategoryDto = serviceCategorySchema.parse({
  id: FIXTURE_IDS.serviceCategories.SERVICES,
  name_mm: 'ဝန်ဆောင်မှု',
  name_en: 'Services',
  sort_order: 1,
  status: ServiceStatus.ACTIVE,
  archived_at: null,
  updated_at: '2026-10-05T09:00:00.000+06:30',
});

/** The Kids category of the scenarios (`service_count` as the panel's `include_counts` answers it). */
export const categoryOf = (
  overrides: Partial<ServiceCategoryDto> & Pick<ServiceCategoryDto, 'id' | 'name_mm'>,
): ServiceCategoryDto =>
  serviceCategorySchema.parse({
    name_en: null,
    sort_order: 1,
    status: ServiceStatus.ACTIVE,
    archived_at: null,
    updated_at: '2026-10-05T09:00:00.000+06:30',
    ...overrides,
  });

export const CATEGORY_KIDS = categoryOf({
  id: '0199a3f2-0000-7000-8010-0000000000b2',
  name_mm: 'ကလေး',
  name_en: 'Kids',
  sort_order: 2,
  service_count: 0,
});

export const service = (
  id: string,
  members: Pick<ServiceListItemDto, 'name_mm' | 'name_en' | 'sort_order'> &
    Partial<ServiceListItemDto>,
): ServiceListItemDto =>
  serviceListItemSchema.parse({
    id,
    category_id: CATEGORY.id,
    pricing_mode: 1,
    buffer_minutes: 0,
    status: ServiceStatus.ACTIVE,
    show_on_website: true,
    branch_ids: [FIXTURE_IDS.branches.B1, FIXTURE_IDS.branches.B2, FIXTURE_IDS.branches.B3],
    unpriced_branch_ids: [],
    duration_range: { min: 30, max: 30 },
    archived_at: null,
    updated_at: '2026-10-05T09:00:00.000+06:30',
    ...members,
  });

export const SERVICES = {
  haircut: service(FIXTURE_IDS.services.HAIRCUT, {
    name_mm: 'ဆံပင်ညှပ်',
    name_en: 'Haircut',
    sort_order: 1,
  }),
  shave: service(FIXTURE_IDS.services.SHAVE, {
    name_mm: 'မုတ်ဆိတ်ရိတ်',
    name_en: 'Shave',
    sort_order: 2,
    duration_range: { min: 15, max: 15 },
  }),
  hairWash: service(FIXTURE_IDS.services.HAIR_WASH, {
    name_mm: 'ခေါင်းလျှော်',
    name_en: 'Hair wash',
    sort_order: 3,
    duration_range: { min: 10, max: 20 },
  }),
} as const;

/** The three branches of `GET /v1/branches` in the service tests. */
export const BRANCH_LIST = BRANCHES;

/** `GET /v1/services/:id` (P2.SVC.03): Haircut sold at B1 – B3 for 30 minutes unless a test says otherwise. */
export const serviceDetail = (members: Partial<ServiceDto> = {}): ServiceDto =>
  serviceSchema.parse({
    ...SERVICES.haircut,
    description_mm: null,
    description_en: null,
    public_description_mm: null,
    public_description_en: null,
    image_attachment_id: null,
    image_url: null,
    branches: BRANCHES.map(({ id }) => ({ branch_id: id, sold: true, duration_minutes: 30 })),
    options: { groups: [], variants: [] },
    ...members,
  });
