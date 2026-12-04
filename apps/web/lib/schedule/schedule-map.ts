import type { RealtimeMap } from '../realtime/hub';
import { scheduleKeys } from './schedule.keys';

// The `useRealtime()` maps of `schedule.changed` (add-schedule-roster task 5.8 · design D6 / "Shared pieces" ·
// AD-SCH-02 · AD-RT-01 · AD-PERF-03 · Part 2 §13 · API-RT-03). One event reaches a browser as up to two copies:
// the branch-room copy (the envelope's `branch_id` is the branch) and the user-room copy for the employee whose
// shifts changed (`branch_id` null). Only active queries refetch, and each key is invalidated once per event.
// The focus refetch of the queries stays; the safety net of #6 covers a missed event.

const SCHEDULE_CHANGED = 'schedule.changed';

/**
 * *Team › Schedule*: a branch copy loads the week read and the "Conflicts to fix" panel again; the user-room
 * copy (a change of the caller's own shifts, or of the employee a barber view shows) loads the roster read only.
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
 * *My schedule*: the user-room copy (`branch_id` null) loads the caller's own read again. The branch-room copy
 * is another person's change at a branch the caller works at, and does not concern this page.
 */
export const MY_SCHEDULE_REALTIME_MAP: RealtimeMap = {
  events: {
    [SCHEDULE_CHANGED]: {
      keys: (envelope) => (envelope.branch_id === null ? [scheduleKeys.mineAll] : []),
    },
  },
  safetyNet: [scheduleKeys.mineAll],
};
