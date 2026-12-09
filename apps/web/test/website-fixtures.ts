import {
  type BranchClosure,
  type BranchHoursWeek,
  type Grant,
  type MeResponse,
  ScopeType,
  type BookingQr,
  type SiteContent,
  type TeamProfile,
  type WebsiteOverview,
  bookingQrSchema,
  branchClosureSchema,
  branchHoursWeekSchema,
  siteContentSchema,
  teamProfileSchema,
  websiteOverviewSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { BRANCH_IDS, PEOPLE } from './branch-fixtures';

// add-website-management part B1 — the people and the answers of the Website screens' tests (the design's
// scenario rows: Monday 05/Oct/2026, `SITE_ORIGIN = https://point.test`, B3 open 9:00 AM – 9:00 PM every day
// with the walk-in fixture's `updated_at`, the B3 closures of 01/Oct – 02/Oct (ended), 04/Oct – 07/Oct
// (current) and 12/Oct – 13/Oct (upcoming)). The builders parse their result with the strict response
// schema, so a test never feeds the screens a shape the API cannot answer.

export const SITE_ORIGIN = 'https://point.test';
export const HOURS_STAMP = '2026-10-01T09:00:00.000+06:30';
export const CLOSURE_STAMP = '2026-10-02T09:00:00.000+06:30';

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [BRANCH_IDS.B3],
});

/** U Kyaw Zin: Admin, every website and branch code at company scope. */
export const kyawZin = (): MeResponse => ({
  ...PEOPLE.kyawZin,
  user: { ...PEOPLE.kyawZin.user, ui_language: 2 },
  grants: [...['website.view', 'website.update', 'branch.view', 'branch.update'].map(company)],
});

/** Ma Hnin: Manager of B3 — both website codes there, `branch.view` only (the seed Manager, D-ROLE-09). */
export const maHnin = (): MeResponse => ({
  ...PEOPLE.hnin,
  user: { ...PEOPLE.hnin.user, ui_language: 2 },
  grants: [atB3('website.view'), atB3('website.update'), atB3('branch.view')],
});

/** Ko Aung: Barber of B3 — no website code. */
export const koAung = (): MeResponse => ({
  ...PEOPLE.aung,
  user: { ...PEOPLE.aung.user, ui_language: 2 },
});

/** A website-only reader of B3 (`website.view` and nothing else). */
export const reader = (): MeResponse => ({
  ...PEOPLE.hnin,
  user: { ...PEOPLE.hnin.user, ui_language: 2 },
  grants: [atB3('website.view')],
});

export const content = (overrides: Partial<SiteContent> = {}): SiteContent =>
  siteContentSchema.parse({
    hero_title: { mm: '', en: null },
    hero_subtitle: { mm: '', en: null },
    cover_image: null,
    share_image: null,
    seo_title: null,
    seo_description: null,
    announcement: null,
    show_prices: false,
    show_barbers: false,
    about_title: { mm: '', en: null },
    about_text: { mm: '', en: null },
    about_image: null,
    gallery: [],
    site_origin: SITE_ORIGIN,
    updated_at: null,
    updated_by: null,
    live_within_seconds: 10,
    ...overrides,
  });

type OverviewBranch = WebsiteOverview['branches'][number];

export const overviewBranch = (
  code: 'B1' | 'B2' | 'B3',
  overrides: Partial<OverviewBranch> = {},
): OverviewBranch => ({
  id: BRANCH_IDS[code],
  code,
  name_mm: `ပွိုင့် ${{ B1: '၁', B2: '၂', B3: '၃' }[code]}.၀`,
  name_en: `Point ${code.slice(1)}.0`,
  is_public: true,
  map_url: null,
  hours_configured: code === 'B3',
  next_closure: null,
  editable: true,
  ...overrides,
});

/** `GET /v1/website`: the admin's overview unless `branches` or `actions` say otherwise. */
export const overviewOf = (overrides: Partial<WebsiteOverview> = {}): WebsiteOverview =>
  websiteOverviewSchema.parse({
    site_origin: SITE_ORIGIN,
    content: content(),
    branches: [
      overviewBranch('B1'),
      overviewBranch('B2'),
      overviewBranch('B3', {
        next_closure: {
          start_date: '2026-10-12',
          end_date: '2026-10-13',
          notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
          notice_en: 'Closed (test)',
        },
      }),
    ],
    counts: { public_branches: 3, services_on_website: 4, public_team: 2 },
    actions: { can_edit_content: true, can_revalidate: true },
    ...overrides,
  });

/** Ma Hnin's overview: B3 only, the content present, no company actions. */
export const managerOverview = (): WebsiteOverview =>
  overviewOf({
    branches: [overviewBranch('B3')],
    counts: { public_branches: 3, services_on_website: 4, public_team: 2 },
    actions: { can_edit_content: false, can_revalidate: false },
  });

/** `GET …/hours` of B3: 9:00 AM – 9:00 PM every day. */
export const weekOf = (overrides: Partial<BranchHoursWeek> = {}): BranchHoursWeek =>
  branchHoursWeekSchema.parse({
    branch_id: BRANCH_IDS.B3,
    configured: true,
    days: Array.from({ length: 7 }, (_, index) => ({
      day_of_week: index + 1,
      is_closed: false,
      opens_at: '09:00',
      closes_at: '21:00',
    })),
    updated_at: HOURS_STAMP,
    updated_by: { user_id: FIXTURE_IDS.users.E002, display_name: 'Ma Hnin' },
    ...overrides,
  });

/** A branch with no hour rows. */
export const emptyWeek = (): BranchHoursWeek =>
  weekOf({ configured: false, days: [], updated_at: null, updated_by: null });

const ZIN_REF = { user_id: FIXTURE_IDS.users.E001, display_name: 'U Kyaw Zin' };

export const closureOf = (overrides: Partial<BranchClosure> = {}): BranchClosure =>
  branchClosureSchema.parse({
    id: '0199a3f2-0000-7000-800c-000000000001',
    branch_id: BRANCH_IDS.B3,
    start_date: '2026-10-12',
    end_date: '2026-10-13',
    notice_mm: 'ပိတ်ရက် (စမ်းသပ်)',
    notice_en: 'Closed (test)',
    state: 'upcoming',
    created_by: ZIN_REF,
    created_at: CLOSURE_STAMP,
    updated_at: CLOSURE_STAMP,
    archived_at: null,
    ...overrides,
  });

export const CLOSURES = {
  upcoming: closureOf(),
  current: closureOf({
    id: '0199a3f2-0000-7000-800c-000000000002',
    start_date: '2026-10-04',
    end_date: '2026-10-07',
    notice_mm: 'ယာယီ ပိတ်ထားပါတယ်',
    notice_en: 'Temporarily closed',
    state: 'current',
  }),
  ended: closureOf({
    id: '0199a3f2-0000-7000-800c-000000000003',
    start_date: '2026-10-01',
    end_date: '2026-10-02',
    notice_mm: 'ပိတ်ပြီး',
    notice_en: null,
    state: 'ended',
  }),
} as const;

const B3_NAMES = { code: 'B3', name_mm: 'ပွိုင့် ၃.၀', name_en: 'Point 3.0' };

/** One row of `GET /v1/website/team`: Ko Aung, shown, rated 4.5, at B3 today 9:00 AM – 9:00 PM. */
export const teamProfile = (overrides: Partial<TeamProfile> = {}): TeamProfile =>
  teamProfileSchema.parse({
    employee_id: FIXTURE_IDS.employees.E003,
    employee_code: 'E003',
    name_mm: 'ကိုအောင်',
    name_en: 'Ko Aung',
    photo_url: null,
    public_profile: true,
    public_specialty_mm: 'ဆံပင်ညှပ်',
    public_specialty_en: 'Haircuts',
    public_rating: 4.5,
    branches: [B3_NAMES],
    today_branches: [
      {
        ...B3_NAMES,
        starts_at: '2026-10-05T09:00:00.000+06:30',
        ends_at: '2026-10-05T21:00:00.000+06:30',
      },
    ],
    shown_on_site: true,
    actions: { can_edit_profile: true, can_rate: true },
    ...overrides,
  });

/** Ko Min: no public profile, no rating, no shift today. */
export const koMin = (overrides: Partial<TeamProfile> = {}): TeamProfile =>
  teamProfile({
    employee_id: FIXTURE_IDS.employees.E004,
    employee_code: 'E004',
    name_mm: 'ကိုမင်း',
    name_en: 'Ko Min',
    public_profile: false,
    public_specialty_mm: null,
    public_specialty_en: null,
    public_rating: null,
    today_branches: [],
    shown_on_site: false,
    ...overrides,
  });

/** `GET /v1/website/booking-qr/<branch>`. */
export const qrOf = (code: 'B1' | 'B2' | 'B3', overrides: Partial<BookingQr> = {}): BookingQr =>
  bookingQrSchema.parse({
    branch_id: BRANCH_IDS[code],
    code,
    name_mm: `ပွိုင့် ${{ B1: '၁', B2: '၂', B3: '၃' }[code]}.၀`,
    name_en: `Point ${code.slice(1)}.0`,
    url: `${SITE_ORIGIN}/book?branch=${code}`,
    display_url: `point.test/book?branch=${code}`,
    logo_url: null,
    is_public: true,
    ...overrides,
  });
