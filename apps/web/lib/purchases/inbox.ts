'use client';

import { useQuery } from '@tanstack/react-query';

import { type CursorPage, type PurchaseListItem, PurchaseStatus } from '@point/shared';

import { api } from '../api/client';
import { PURCHASES_REALTIME_MAP } from '../realtime/purchases-map';
import { useRealtime } from '../realtime/use-realtime';
import { useCan } from '../session/grants';
import { useMe } from '../session/use-me';
import { purchaseKeys } from './purchases.keys';

// The *Purchases* tab of the approvals inbox (add-purchases spec "The Approvals inbox lists purchases waiting to
// post" · design D11 · PU7 ★ · AD-NTF-04 · AD-NTF-05 · P8.DSH.04): the DRAFT purchases whose post request stands
// (`GET /purchases?post_requested=true&status=1&limit=100`), kept when every branch of the purchase is covered by
// the user's `purchase.post` and the user did not create it ("own never counted"). One query feeds the count on
// the tab and the list below it. It sits under `['purchases-waiting']`, which every own write and the
// `stock.purchase_posted` event load again, and — as the shell asks — it loads again on window focus.

const LIMIT = 100;
const WAITING_PATH = `/purchases?${new URLSearchParams({
  post_requested: 'true',
  status: String(PurchaseStatus.DRAFT),
  limit: String(LIMIT),
}).toString()}`;

/** The purchases the user may post, waiting for it; `data` is `undefined` while loading. */
export function useWaitingPurchases() {
  const can = useCan();
  const me = useMe().data?.user.id;
  // The purchases map also runs here, so the badge follows an event while no purchase screen is open.
  useRealtime(PURCHASES_REALTIME_MAP);
  return useQuery({
    queryKey: purchaseKeys.waiting,
    queryFn: async () => (await api<CursorPage<PurchaseListItem>>(WAITING_PATH)).items,
    select: (items) =>
      items.filter(
        (item) =>
          item.created_by.user_id !== me &&
          item.branch_ids.every((branchId) => can('purchase.post', { branchId })),
      ),
    enabled: me !== undefined,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    retry: false,
  });
}

/** The count of the tab: `undefined` while the first load runs. */
export function useWaitingPurchasesCount(): number | undefined {
  return useWaitingPurchases().data?.length;
}
