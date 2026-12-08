import { earningsKeys } from '../earnings/earnings.keys';
import { posKeys } from '../pos/pos.keys';
import type { RealtimeEventEntry, RealtimeMap } from './hub';

// What Today refetches when the walk-in's events arrive (AD-TODAY-02 · AD-RT-01 · add-realtime-gateway
// design D10): my open visits, and the visit or sale the event names. The safety net keeps the list at most
// 5 minutes old on a visible page.

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const visitEntry: RealtimeEventEntry = {
  keys: (envelope) => {
    const id = text(envelope.data['visit_id']);
    return id === undefined
      ? [posKeys.openVisits, earningsKeys.all]
      : [posKeys.openVisits, posKeys.visit(id), earningsKeys.all];
  },
};

// A finished sale changes today's sales and the month's estimate (add-commission-estimate design D8).
const saleEntry: RealtimeEventEntry = {
  keys: (envelope) => {
    const id = text(envelope.data['sale_id']);
    return id === undefined
      ? [posKeys.openVisits, earningsKeys.all]
      : [posKeys.openVisits, posKeys.sale(id), earningsKeys.all];
  },
};

export const TODAY_REALTIME_MAP: RealtimeMap = {
  events: {
    'visit.started': visitEntry,
    'visit.completed': visitEntry,
    'visit.incomplete': visitEntry,
    'visit.finished': visitEntry,
    'sale.updated': saleEntry,
    'sale.finished': saleEntry,
    'sale.cancelled': saleEntry,
  },
  safetyNet: [posKeys.openVisits],
};
