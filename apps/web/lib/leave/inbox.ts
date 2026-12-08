'use client';

import { useQuery } from '@tanstack/react-query';

import { type CursorPage, type Leave, LeaveStatus } from '@point/shared';

import { api } from '../api/client';
import { useRealtime } from '../realtime/use-realtime';
import { useMe } from '../session/use-me';
import { LEAVE_REALTIME_MAP } from './leave-map';
import { leaveKeys } from './leave.keys';

// The *Leave* tab of the approvals inbox (add-leave-requests spec "Pending leaves appear in the approvals
// inbox" · AD-NTF-04 · AD-NTF-05 · AD-RT-01 · P2.LV.01 · design D10): the PENDING leaves (`status=1`) of the
// employees in the scope of the user's `leave.approve`, without the user's own (they could not decide them —
// `self_approval`; AD-NTF-04 "own requests are never counted"). One query feeds the count on the tab and the
// list below it. It sits under the `['leaves']` prefix, so every own write and every `leave.*` event of the
// leave map load it again, and — as the shell asks — it loads again on window focus.

const PAGE = 100;
/** A safety stop: 10 pages of 100 pending leaves is far beyond any branch. */
const MAX_PAGES = 10;

async function pendingLeaves(): Promise<Leave[]> {
  const items: Leave[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const query = new URLSearchParams({ limit: String(PAGE) });
    query.append('status', String(LeaveStatus.PENDING));
    if (cursor !== null) query.set('cursor', cursor);
    const answer: CursorPage<Leave> = await api<CursorPage<Leave>>(`/leaves?${query.toString()}`);
    items.push(...answer.items);
    cursor = answer.next_cursor;
    if (cursor === null) break;
  }
  return items;
}

/** The pending leaves the user may decide; `data` is `undefined` while loading. */
export function useLeaveInbox() {
  const ownEmployee = useMe().data?.employee.id;
  // The leave map also runs here, so the badge follows an event while no leave screen is open.
  useRealtime(LEAVE_REALTIME_MAP);
  return useQuery({
    queryKey: leaveKeys.teamPage({ inbox: true }),
    queryFn: pendingLeaves,
    select: (leaves) => leaves.filter((leave) => leave.employee_id !== ownEmployee),
    enabled: ownEmployee !== undefined,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/** The count of the tab: `undefined` while the first load runs. */
export function useLeaveInboxCount(): number | undefined {
  return useLeaveInbox().data?.length;
}
