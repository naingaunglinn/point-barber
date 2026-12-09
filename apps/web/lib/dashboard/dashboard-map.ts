import { dashboardKeys } from './dashboard.keys';
import type { RealtimeEventEntry, RealtimeMap } from '../realtime/hub';

// What Home refetches when an event arrives (add-dashboards owner DS10 ★ · ADR-008 · add-realtime-gateway design D10):
// a finished or cancelled sale, a booking, a leave request or decision, a clock event and a new notification. The events
// carry ids and status only, so the whole dashboard reads again; the safety net keeps it at most 5 minutes old.
const reload: RealtimeEventEntry = { keys: () => [dashboardKeys.all] };

export const DASHBOARD_REALTIME_MAP: RealtimeMap = {
  events: {
    'sale.finished': reload,
    'sale.cancelled': reload,
    'booking.created': reload,
    'booking.updated': reload,
    'leave.requested': reload,
    'leave.decided': reload,
    'leave.cancelled': reload,
    'attendance.clocked': reload,
    'notification.created': reload,
  },
  safetyNet: [dashboardKeys.all],
};
