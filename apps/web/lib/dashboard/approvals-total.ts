'use client';

import { useInboxTabs } from '../inbox/registry';
import { useApprovalCounts } from './queries';

/**
 * The number on the Approvals badge (add-dashboards owner DS9 ★ · AD-NTF-05): `total` of `GET /v1/approvals/counts`, one
 * request instead of the sum of the tabs; 0 while it loads (no badge). The request is made only for a user with at least one
 * visible tab, the same rule as the item itself. The tabs keep their own counts.
 */
export function useApprovalsTotal(): number {
  const visible = useInboxTabs().length > 0;
  return useApprovalCounts(visible).data?.total ?? 0;
}
