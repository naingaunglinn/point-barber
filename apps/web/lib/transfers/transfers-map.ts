import type { RealtimeEventEntry, RealtimeMap } from '../realtime/hub';
import { transferKeys } from './transfer.keys';

// What the transfer screens and Today refetch when a transfer is sent or received (add-stock-transfers task 7.1 · design
// D10 · D11 · spec "Send announces the transfer to its receiver" · "Receive tells the creator and the sender" · API-RT-03 ·
// AD-PERF-03 · AD-RT-01 · AD-NTF-03 · add-realtime-gateway design D10): the lists, the transfer the event names and the
// receiver's "Transfer to receive" card. The event holds ids and counts only; the screens read the authorised data again.
// The toast of `stock.transfer_sent` is the notification's (`notification.created` of #18 — type `toast` true), not this
// map's. Only active queries refetch. The safety net keeps the screens at most 5 minutes old on a visible page, and
// after a reconnect, when events may have been missed.

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const entry: RealtimeEventEntry = {
  keys: (envelope) => {
    const id = text(envelope.data['transfer_id']) ?? envelope.entity_id ?? undefined;
    return id === undefined
      ? [transferKeys.list, transferKeys.oneAll, transferKeys.mine]
      : [transferKeys.list, transferKeys.one(id), transferKeys.mine];
  },
};

export const TRANSFERS_REALTIME_MAP: RealtimeMap = {
  events: { 'stock.transfer_sent': entry, 'stock.transfer_received': entry },
  safetyNet: [transferKeys.list, transferKeys.oneAll, transferKeys.mine],
};
