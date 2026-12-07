import type { RealtimeEventEntry, RealtimeMap } from '../realtime/hub';
import { countKeys } from './count.keys';

// What the Stock counts screens refetch when `stock.count_updated` arrives (add-stock-counts task 6.7 · design D13 ·
// spec "Phones counting together stay in step" · AD-PERF-03 · AD-RT-01 · add-realtime-gateway design D10): the list
// and, for the count the event names, the count and its review — so a second phone counting the same branch sees
// the progress without a reload. Only active queries refetch. The safety net keeps the screens at most 5 minutes
// old on a visible page, and after a reconnect, when events may have been missed.

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const updated: RealtimeEventEntry = {
  keys: (envelope) => {
    const id = text(envelope.data['count_id']) ?? envelope.entity_id ?? undefined;
    return id === undefined
      ? [countKeys.list, countKeys.oneAll, countKeys.reviewAll]
      : [countKeys.list, countKeys.one(id), countKeys.reviewOf(id)];
  },
};

export const COUNTS_REALTIME_MAP: RealtimeMap = {
  events: { 'stock.count_updated': updated },
  safetyNet: [countKeys.list, countKeys.oneAll, countKeys.reviewAll],
};
