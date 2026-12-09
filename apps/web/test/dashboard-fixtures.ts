import { BranchStatus, type Grant, type MeResponse, ScopeType } from '@point/shared';

import { IDS, meOf } from './pos-fixtures';

// add-dashboards part B1 — the people and the answers of Home (spec-fixtures §1 – §2: U Kyaw Zin Admin, Ma Hnin Manager at B3,
// Ko Aung Barber at B3 holding `stock.usage`). Monday 05/Oct/2026, 4:00 PM.
export const B1_ID = '0199a3f2-0000-7000-8001-0000000000b1';
const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [IDS.B3],
});

const branchOf = (id: string, code: string, name: string) => ({
  id,
  code,
  name_mm: name,
  name_en: name,
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
});
const B1 = branchOf(B1_ID, 'B1', 'Point 1.0');
const B3 = branchOf(IDS.B3, 'B3', 'Point 3.0');

export const KYAW_ZIN: MeResponse = meOf({
  user: { ...meOf().user, id: '0199a3f2-0000-7000-8002-00000000e001', email: 'kyawzin@point.test' },
  grants: ['report_sales.view', 'leave.approve', 'pnl.view'].map(company),
  branches_in_scope: [B1, B3],
});
export const MA_HNIN: MeResponse = meOf({
  user: { ...meOf().user, id: '0199a3f2-0000-7000-8002-00000000e002', email: 'hnin@point.test' },
  grants: ['report_sales.view', 'leave.approve'].map(atB3),
});
/** A Barber: no tile code, `stock.usage` (a `stock.view⁺` code) — so three cards. */
export const KO_AUNG: MeResponse = meOf({ grants: ['sale.create', 'stock.usage'].map(atB3) });
/** A Barber with no card code either. */
export const KO_HTET: MeResponse = meOf({ grants: ['sale.create'].map(atB3) });

export const TILE_REVENUE = {
  key: 'revenue_today',
  report_key: 'sales',
  value: 27_000,
  unit: 'money',
  comparison: {
    previous_value: 20_000,
    change_percent: 35,
    previous_from: '2026-10-04',
    previous_to: '2026-10-04',
  },
  as_of: '2026-10-05T16:00:00+06:30',
  link: { report_key: 'sales', query: { from: '2026-10-05', to: '2026-10-05' } },
} as const;
export const TILE_VISITS = {
  key: 'service_visits_today',
  report_key: 'sales',
  value: 3,
  unit: 'count',
  comparison: null,
  as_of: '2026-10-05T16:00:00+06:30',
  link: { report_key: 'sales', query: {} },
} as const;
export const TILE_MONTH = {
  key: 'revenue_month',
  report_key: 'sales',
  value: 120_000,
  unit: 'money',
  comparison: {
    previous_value: 150_000,
    change_percent: -20,
    previous_from: '2026-09-01',
    previous_to: '2026-09-05',
  },
  as_of: '2026-10-05T16:00:00+06:30',
  link: { report_key: 'sales', query: {} },
} as const;

export const overviewOf = (tiles: readonly object[], at = '2026-10-05T16:00:00+06:30') => ({
  scope: { branch_id: null, branch_ids: [IDS.B3] },
  date: '2026-10-05',
  tiles,
  generated_at: at,
});
export const attentionOf = (items: readonly object[]) => ({
  items,
  generated_at: '2026-10-05T16:00:00+06:30',
});
export const card = (key: string, count: number, path = '/approvals', query: object = {}) => ({
  key,
  count,
  link: { path, query },
});

export const MY_DAY = {
  date: '2026-10-05',
  branch_id: IDS.B3,
  clock: null,
  shifts_today: [
    {
      branch_id: IDS.B3,
      starts_at: '2026-10-05T09:00:00+06:30',
      ends_at: '2026-10-05T18:00:00+06:30',
    },
  ],
  current_visit: null,
  next_booking: null,
  upcoming_bookings: [],
  completed_today_count: 1,
  unread_notifications: 2,
  pending: { leave_requests: 1, discount_requests: 0 },
  earnings_visible: false,
  earnings: null,
  generated_at: '2026-10-05T16:00:00+06:30',
};
