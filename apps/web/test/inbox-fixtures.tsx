import { useQuery } from '@tanstack/react-query';

import { type Grant, type MeResponse, ScopeType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { api } from '../lib/api/client';
import { registerInboxTab, resetInboxTabs } from '../lib/inbox/registry';
import { meOf } from './pos-fixtures';

// add-notifications-inbox group 2 — the people and the test tabs of the approvals shell's tests (spec
// "The approvals inbox is a shell…", spec-fixtures §2, Monday 05/Oct/2026): Ma Hnin holds both approval
// codes at B3, Ko Htet (Barber · B1) only `leave.approve` through the test role "Leave approver" at B1,
// Ko Aung none. The tabs are test tabs: the shell knows no real tab.

const B3 = FIXTURE_IDS.branches.B3;
const B1 = FIXTURE_IDS.branches.B1;
const at = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});

export const INBOX_PEOPLE: Readonly<Record<'hnin' | 'htet' | 'aung', MeResponse>> = {
  hnin: meOf({
    user: { ...meOf().user, id: FIXTURE_IDS.users.E002, email: 'hnin@point.test' },
    grants: [at('discount.approve', B3), at('leave.approve', B3)],
  }),
  htet: meOf({
    user: { ...meOf().user, id: FIXTURE_IDS.users.E003, email: 'htet@point.test' },
    grants: [at('leave.approve', B1)],
  }),
  aung: meOf({ grants: [at('sale.create', B3)] }),
};

const testKeys = { count: (path: string) => ['inbox-test', path] as const };

/** The count of a test tab: a query with the shell's rule (refetch on focus), answered by the test's fetch. */
export function queryCount(path: string): () => number | undefined {
  return function useQueryCount() {
    const query = useQuery({
      queryKey: testKeys.count(path),
      queryFn: async () => (await api<{ count: number }>(path)).count,
      staleTime: 0,
      refetchOnWindowFocus: true,
    });
    return query.data;
  };
}

/** Page content of the test lists (a value, not JSX text — CG-I18N-01 lints JSX text). */
const LEAVE_LIST = 'Leave list';
const DISCOUNT_LIST = 'Discount list';

/** Two test tabs: Discount (order 10, `discount.approve`) and Leave (order 20, `leave.approve`). */
export function registerTestTabs({
  discount = () => 1,
  leave = () => 2,
}: {
  readonly discount?: () => number | undefined;
  readonly leave?: () => number | undefined;
} = {}): void {
  resetInboxTabs();
  // Registered out of order on purpose: the shell orders by `order`.
  registerInboxTab({
    key: 'leave',
    labelKey: 'team.nav.leave',
    order: 20,
    visible: (can) => can('leave.approve'),
    useCount: leave,
    List: function LeaveList() {
      return <p>{LEAVE_LIST}</p>;
    },
  });
  registerInboxTab({
    key: 'discount',
    labelKey: 'discounts.title',
    order: 10,
    visible: (can) => can('discount.approve'),
    useCount: discount,
    List: function DiscountList() {
      return <p>{DISCOUNT_LIST}</p>;
    },
  });
}
