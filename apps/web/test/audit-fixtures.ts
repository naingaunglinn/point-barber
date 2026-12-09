import {
  type AuditEvent,
  type AuditEventListItem,
  type Grant,
  type MeResponse,
  BranchStatus,
  ScopeType,
  auditEventListItemSchema,
  auditEventSchema,
} from '@point/shared';
import { vi } from 'vitest';

import { IDS, meOf } from './pos-fixtures';
import { json } from './render';

// add-audit-log-screen part B1 — whole DTOs of the audit screens' tests: the rows R1 – R6t of the spec's
// fixture morning (Monday 05/Oct/2026) as P8.AUD.01 / 02 answer them. Each builder parses its result with the
// strict response schema, so a test never feeds a screen a shape the API cannot answer.

export const AUDIT_IDS = {
  B3: IDS.B3,
  B1: '0199a3f2-0000-7000-8001-0000000000b1',
  KYAW_ZIN: '0199a3f2-0000-7000-8002-00000000e001',
  HNIN: '0199a3f2-0000-7000-8002-00000000e002',
  AUNG: IDS.AUNG_USER,
  R1: '0199a3f2-0000-7000-8040-000000000001',
  R2: '0199a3f2-0000-7000-8040-000000000002',
  R3: '0199a3f2-0000-7000-8040-000000000003',
  R4: '0199a3f2-0000-7000-8040-000000000004',
  R5: '0199a3f2-0000-7000-8040-000000000005',
  R6: '0199a3f2-0000-7000-8040-000000000006',
  R6T: '0199a3f2-0000-7000-8040-000000000007',
  SALE: IDS.SALE,
  CUSTOMER: '0199a3f2-0000-7000-8041-000000000001',
  REQUEST: '0199a3f2-0000-7000-8042-000000000001',
} as const;

const KYAW_ZIN = { user_id: AUDIT_IDS.KYAW_ZIN, display_name: 'U Kyaw Zin' };
const HNIN = { user_id: AUDIT_IDS.HNIN, display_name: 'Ma Hnin' };
const AUNG = { user_id: AUDIT_IDS.AUNG, display_name: 'Ko Aung' };

export function rowOf(overrides: Partial<AuditEventListItem> = {}): AuditEventListItem {
  return auditEventListItemSchema.parse({
    id: AUDIT_IDS.R1,
    occurred_at: '2026-10-05T09:10:00.000+06:30',
    source: 1,
    action: 'branch.update',
    entity_type: 'branches',
    entity_id: AUDIT_IDS.B3,
    branch_id: AUDIT_IDS.B3,
    actor: KYAW_ZIN,
    device_label: 'Windows · Chrome',
    reason: null,
    has_changes: true,
    request_id: null,
    link_path: `/settings/branches/${AUDIT_IDS.B3}`,
    ...overrides,
  });
}

/** R1 … R6t as the list returns them, newest first (R6t sorts before R6 in the same second). */
export const R1 = rowOf();
export const R2 = rowOf({
  id: AUDIT_IDS.R2,
  occurred_at: '2026-10-05T09:20:00.000+06:30',
  entity_id: AUDIT_IDS.B1,
  branch_id: AUDIT_IDS.B1,
  link_path: `/settings/branches/${AUDIT_IDS.B1}`,
});
export const R3 = rowOf({
  id: AUDIT_IDS.R3,
  occurred_at: '2026-10-05T09:30:00.000+06:30',
  action: 'customer.update',
  entity_type: 'customers',
  entity_id: AUDIT_IDS.CUSTOMER,
  branch_id: null,
  actor: HNIN,
  link_path: `/customers/${AUDIT_IDS.CUSTOMER}`,
});
export const R5 = rowOf({
  id: AUDIT_IDS.R5,
  occurred_at: '2026-10-05T09:50:00.000+06:30',
  action: 'visit.start',
  entity_type: 'visits',
  entity_id: IDS.VISIT,
  branch_id: AUDIT_IDS.B1,
  actor: HNIN,
  has_changes: false,
  link_path: null,
});
export const R6 = rowOf({
  id: AUDIT_IDS.R6,
  occurred_at: '2026-10-05T10:42:00.000+06:30',
  action: 'sale.finish',
  entity_type: 'sales',
  entity_id: AUDIT_IDS.SALE,
  actor: AUNG,
  request_id: AUDIT_IDS.REQUEST,
  link_path: `/sales/${AUDIT_IDS.SALE}`,
});
export const R6T = rowOf({
  id: AUDIT_IDS.R6T,
  occurred_at: '2026-10-05T10:42:00.000+06:30',
  source: 2,
  action: 'UPDATE',
  entity_type: 'sales',
  entity_id: AUDIT_IDS.SALE,
  actor: null,
  device_label: null,
  request_id: AUDIT_IDS.REQUEST,
  link_path: `/sales/${AUDIT_IDS.SALE}`,
});

/** What Ma Hnin (manager of B3) sees on 05/Oct (spec "Ma Hnin lists the morning"). */
export const HNIN_ROWS = [R6T, R6, R5, R3, R1] as const;
/** What the company admin sees (R4 is Kyaw Zin's branch-less customer edit). */
export const R4 = rowOf({
  id: AUDIT_IDS.R4,
  occurred_at: '2026-10-05T09:40:00.000+06:30',
  action: 'customer.update',
  entity_type: 'customers',
  entity_id: '0199a3f2-0000-7000-8041-000000000002',
  branch_id: null,
  link_path: '/customers/0199a3f2-0000-7000-8041-000000000002',
});
export const ADMIN_ROWS = [R6T, R6, R5, R4, R3, R2, R1] as const;

/** One row's detail (P8.AUD.02). */
export function eventOf(
  row: AuditEventListItem,
  overrides: Partial<Omit<AuditEvent, keyof AuditEventListItem>> & Partial<AuditEventListItem> = {},
): AuditEvent {
  return auditEventSchema.parse({
    ...row,
    changes: [],
    before_data: null,
    after_data: null,
    related: [],
    ...overrides,
  });
}

/** R1: the B3 phone, null → "09 7700 0003". */
export const R1_EVENT = eventOf(R1, {
  changes: [
    { field: 'phone', label_key: 'field.branches.phone', before: null, after: '09 7700 0003' },
  ],
  before_data: { phone: null },
  after_data: { phone: '09 7700 0003' },
});
/** R6: the finish, with its trigger row as the related one. */
export const R6_EVENT = eventOf(R6, {
  changes: [],
  related: [R6T],
});

const grant = (code: string, scope: 'company' | readonly string[]): Grant =>
  scope === 'company'
    ? { code, scope_type: ScopeType.COMPANY, branch_ids: [] }
    : { code, scope_type: ScopeType.BRANCHES, branch_ids: [...scope] };

const branch = (id: string, code: string, mm: string, en: string) => ({
  id,
  code,
  name_mm: mm,
  name_en: en,
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
});
const POINT_3 = branch(AUDIT_IDS.B3, 'B3', 'ပွိုင့် ၃.၀', 'Point 3.0');
const POINT_1 = branch(AUDIT_IDS.B1, 'B1', 'ပွိုင့် ၁.၀', 'Point 1.0');

/** Ma Hnin: manager of B3, `audit.view` at B3 only. */
export const HNIN_ME: MeResponse = meOf({
  grants: [grant('audit.view', [AUDIT_IDS.B3])],
  branches_in_scope: [POINT_3],
});
/** U Kyaw Zin: company admin, `audit.view` for the company, two branches. */
export const KYAW_ZIN_ME: MeResponse = meOf({
  grants: [grant('audit.view', 'company')],
  branches_in_scope: [POINT_1, POINT_3],
});
/** A manager with `audit.view` at B1 only, who also sees B3 through another code. */
export const KO_ZAW_ME: MeResponse = meOf({
  grants: [grant('audit.view', [AUDIT_IDS.B1]), grant('branch.view', 'company')],
  branches_in_scope: [POINT_1, POINT_3],
});
/** Ko Aung, a barber: no `audit.view`. */
export const AUNG_ME: MeResponse = meOf({ grants: [grant('sale.create', [AUDIT_IDS.B3])] });

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

/** Answers `fetch` by method and path (the query is read by the handler); an unrouted call answers 404. */
export function auditFetch(
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  routes: Record<string, Handler>,
) {
  const calls: { method: string; url: URL; init: RequestInit | undefined }[] = [];
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    calls.push({ method, url, init });
    const route = routes[`${method} ${url.pathname.replace(/^\/api\/v1/, '')}`];
    return route === undefined
      ? json(404, { code: 'not_found', request_id: '' })
      : route(url, init);
  });
  return calls;
}

export const page = (items: readonly AuditEventListItem[], next_cursor: string | null = null) =>
  json(200, { items, next_cursor, total: null });
