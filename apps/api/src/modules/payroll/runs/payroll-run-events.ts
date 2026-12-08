import { type Room, payrollRunUpdated, userRoom } from '@point/shared';

import type { DomainEvent } from '../../../common/events/domain-events.js';

// The pure builder of `payroll.run_updated` (design D8 · API-RT-02 · P5-RULE-19): the run id, its status and its
// period — no amount, no name. It goes to the `user:` rooms given, never to `company` or a `branch:` room.

export interface AnnouncedRun {
  readonly id: string;
  readonly status: number;
  readonly period_start: string;
  readonly period_end: string;
}

export const payrollRunEvents = {
  updated(run: AnnouncedRun, userIds: readonly string[]): DomainEvent {
    const rooms: Room[] = [...new Set(userIds)].map(userRoom);
    return {
      name: payrollRunUpdated.name,
      payload: payrollRunUpdated.payload.parse({
        run_id: run.id,
        status: run.status,
        period_start: run.period_start,
        period_end: run.period_end,
      }),
      rooms,
    };
  },
};
