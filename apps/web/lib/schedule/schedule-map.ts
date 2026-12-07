import type { RealtimeMap } from '../realtime/hub';
import { scheduleKeys } from './schedule.keys';

// The `useRealtime()` maps of `schedule.changed` (add-schedule-roster task 5.8 · design D6 / "Shared pieces" ·
// AD-SCH-02 · AD-RT-01 · AD-PERF-03 · Part 2 §13 · API-RT-03). One event reaches a browser as up to two copies:
// the branch-room copy and the user-room copy for the employee whose shifts changed. Both carry the payload
// `{ branch_id?, employee_id?, dates }` — the user-room copy keeps `branch_id` too and omits it only when several
// branches are touched — and the envelope does not say which room delivered it, so a map decides by what the
// payload names: the employee (`data.employee_id`) and the branch (`branch_id`). Only active queries refetch, and
// each key is invalidated once per event.
// The focus refetch of the queries stays; the safety net of #6 covers a missed event.

const SCHEDULE_CHANGED = 'schedule.changed';

/**
 * *Team › Schedule*: every copy loads the roster read again (the week, or a barber view of the employee the
 * event names); a copy that names a branch also loads the "Conflicts to fix" panel. The closure copy
 * (`{ branch_id, dates }`) is the same event for the roster.
 */
export const ROSTER_REALTIME_MAP: RealtimeMap = {
  events: {
    [SCHEDULE_CHANGED]: {
      keys: (envelope) =>
        envelope.branch_id === null
          ? [scheduleKeys.rosterAll]
          : [scheduleKeys.rosterAll, scheduleKeys.conflictsAll],
    },
  },
  safetyNet: [scheduleKeys.rosterAll, scheduleKeys.conflictsAll],
};

/**
 * *My schedule*: an event that names the caller's own employee loads the caller's own read again, whichever
 * room delivered it and whether or not it carries a `branch_id`. An event for another employee (a branch
 * copy of someone else's change) loads nothing. Until `/me` is loaded the map loads nothing.
 */
export function myScheduleRealtimeMap(ownEmployeeId: string | undefined): RealtimeMap {
  return {
    events: {
      [SCHEDULE_CHANGED]: {
        keys: (envelope) => {
          const named = envelope.data['employee_id'];
          return ownEmployeeId !== undefined && named === ownEmployeeId
            ? [scheduleKeys.mineAll]
            : [];
        },
      },
    },
    safetyNet: [scheduleKeys.mineAll],
  };
}
