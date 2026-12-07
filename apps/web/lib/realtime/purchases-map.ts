import { catalogueKeys } from '../products/products.keys';
import { purchaseKeys } from '../purchases/purchases.keys';
import type { RealtimeEventEntry, RealtimeMap } from './hub';

// What the purchase screens refetch when a purchase is posted (add-purchases task 8.1 · API-RT-03 · AD-PERF-03 ·
// design D10 / D11): the lists, the page of that purchase, the list of purchases waiting to post and the product
// pages (their stock by branch and last purchase cost). The event holds ids only; only active queries refetch.
// The safety net keeps the lists and the waiting list at most 5 minutes old on a visible page.

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const postedEntry: RealtimeEventEntry = {
  keys: (envelope) => {
    const id = text(envelope.data['purchase_id']);
    return [
      purchaseKeys.list,
      ...(id === undefined ? [] : [purchaseKeys.detail(id)]),
      purchaseKeys.waiting,
      catalogueKeys.productRoot,
    ];
  },
};

export const PURCHASES_REALTIME_MAP: RealtimeMap = {
  events: { 'stock.purchase_posted': postedEntry },
  safetyNet: [purchaseKeys.list, purchaseKeys.waiting],
};
