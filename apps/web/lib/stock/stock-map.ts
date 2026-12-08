import type { RealtimeEventEntry, RealtimeMap } from '../realtime/hub';
import { stockKeys } from './stock.keys';

// What the stock screens refetch when another person's stock write arrives (add-stock-levels-usage task 8.1 · design
// D14 · spec "Stock events carry ids, status and counts only" · API-RT-03 · AD-PERF-03 · AD-RT-01 · add-realtime-gateway
// design D10): `stock.changed` loads the levels, the movements and the product picker of the branch it names again;
// `stock.low` loads the levels again (the flag changes with the quantity). The event holds ids only; the screens read
// the authorised data again. Only active queries refetch. The safety net keeps the screens at most 5 minutes old on a
// visible page, and after a reconnect, when events may have been missed.

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const changed: RealtimeEventEntry = {
  keys: (envelope) => {
    const branchId = text(envelope.data['branch_id']) ?? envelope.branch_id ?? undefined;
    return [
      stockKeys.levels,
      stockKeys.movements,
      branchId === undefined ? stockKeys.pickerAll : stockKeys.pickerOf(branchId),
    ];
  },
};

const low: RealtimeEventEntry = { keys: () => [stockKeys.levels] };

export const STOCK_REALTIME_MAP: RealtimeMap = {
  events: { 'stock.changed': changed, 'stock.low': low },
  safetyNet: [stockKeys.levels, stockKeys.movements, stockKeys.pickerAll],
};
