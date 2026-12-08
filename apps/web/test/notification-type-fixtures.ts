import {
  type Grant,
  type MeResponse,
  type NotificationType,
  ScopeType,
  notificationTypeSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { meOf } from './pos-fixtures';

// add-notifications-inbox group 9 — the people and the types of Settings › Notification types (spec-fixtures §2):
// U Kyaw Zin is Admin at company scope (both codes), Ma Hnin holds the test role "Types viewer"
// (`notification.view`) at B3, Ko Aung holds no notification code. Each type is parsed with the strict
// response schema, so a test never feeds the screen a shape the API cannot answer.

const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [FIXTURE_IDS.branches.B3],
});

export const TYPE_PEOPLE: Readonly<
  Record<'kyawZin' | 'viewer' | 'editorAtB3' | 'aung', MeResponse>
> = {
  kyawZin: meOf({ grants: [company('notification.view'), company('notification.update')] }),
  /** Ma Hnin, "Types viewer" at B3. */
  viewer: meOf({ grants: [atB3('notification.view'), atB3('sale.create')] }),
  /** `notification.update` at a branch only: the list, no switch (company master). */
  editorAtB3: meOf({ grants: [atB3('notification.update')] }),
  aung: meOf({ grants: [atB3('sale.create')] }),
};

export const T1 = '2026-10-05T10:00:00.000+06:30';
export const T2 = '2026-10-05T10:05:00.000+06:30';

export function typeOf(
  code: string,
  category: number,
  over: Partial<NotificationType> = {},
): NotificationType {
  return notificationTypeSchema.parse({
    code,
    category,
    is_mandatory: false,
    enabled: true,
    default_recipient_rule: 3,
    related_code: null,
    emitted_by: 'Part 3 · P3.BKG.02',
    updated_at: T1,
    ...over,
  });
}

/** The three types of the scenario: `booking.new`, `job.failed` and `login.new_device`. */
export const TYPES: readonly NotificationType[] = [
  typeOf('booking.new', 1, { default_recipient_rule: 4 }),
  typeOf('job.failed', 6, {
    is_mandatory: true,
    default_recipient_rule: 1,
    related_code: 'settings.update',
    emitted_by: 'Part 1 · ADR-002',
  }),
  typeOf('login.new_device', 6, { is_mandatory: true, emitted_by: 'Part 1 · D-AUTH-05' }),
];
