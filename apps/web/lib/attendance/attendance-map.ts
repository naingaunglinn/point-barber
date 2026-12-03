'use client';

import type { RealtimeMap } from '../realtime/hub';
import { useRealtime } from '../realtime/use-realtime';
import { useMe } from '../session/use-me';
import { attendanceKeys } from './attendance.keys';

// What the attendance screens refetch when `attendance.clocked` arrives (AD-RT-01 · ADR-008 · add-attendance-clock
// design D10, task 8.2): the own clock status and the own attendance lists — only when the event is about the
// signed-in employee. A manager who sees a colleague's clock event (it reaches the `attendance.view` holders
// too) changes nothing of their own clock. Ids only travel in the event (RT-11 = B); the refetch reads the rest.

/** The map for one employee: `attendance.clocked` of that employee invalidates `['attendance','status']` and `['attendance','me']`. */
export function attendanceRealtimeMap(employeeId: string): RealtimeMap {
  return {
    events: {
      'attendance.clocked': {
        keys: (envelope) =>
          envelope.data['employee_id'] === employeeId
            ? [attendanceKeys.status, attendanceKeys.meAll]
            : [],
      },
    },
  };
}

/** Registers the map of the signed-in employee while the component is mounted; nothing before `/me` is loaded. */
export function useAttendanceRealtime(): void {
  const employeeId = useMe().data?.employee.id;
  useRealtime(attendanceRealtimeMap(employeeId ?? ''));
}
