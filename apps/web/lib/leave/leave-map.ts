import type { RealtimeEventEntry, RealtimeMap } from '../realtime/hub';
import { LEAVE_INVALIDATIONS } from './leave.keys';

// What the leave screens refetch when a `leave.*` event arrives (add-leave-requests task 6.7 · design D10 ·
// AD-PERF-03 · AD-RT-01 · add-realtime-gateway design D10): Team › Leave, My leave, and the
// drawer's leave and affected bookings — the three key prefixes every own write invalidates. A leave is requested, edited,
// decided or cancelled by someone else, so all three lists may change; the event names its leave, but the prefixes cover it
// and the lists besides. Only active queries refetch. The safety net keeps the screens at most 5 minutes old on a visible
// page, and after a reconnect, when events may have been missed.

const changed: RealtimeEventEntry = { keys: () => [...LEAVE_INVALIDATIONS] };

export const LEAVE_REALTIME_MAP: RealtimeMap = {
  events: {
    'leave.requested': changed,
    'leave.decided': changed,
    'leave.cancelled': changed,
  },
  safetyNet: [...LEAVE_INVALIDATIONS],
};
