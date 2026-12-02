import { type Room, receivableChanged, userRoom } from '@point/shared';

import type { DomainEvent } from '../../../../common/events/domain-events.js';

// The pure builder of `receivable.changed` (design D9 · API-RT-02 · P5-RULE-19): ids and status only —
// no amount, no text. It goes to the user rooms given, never to `company` or a `branch:` room.

export interface ChangedReceivable {
  readonly id: string;
  readonly employee_id: string;
  readonly status: number;
}

export const receivableEvents = {
  changed(receivable: ChangedReceivable, userIds: readonly string[]): DomainEvent {
    const rooms: Room[] = [...new Set(userIds)].map(userRoom);
    return {
      name: receivableChanged.name,
      payload: receivableChanged.payload.parse({
        receivable_id: receivable.id,
        employee_id: receivable.employee_id,
        status: receivable.status,
      }),
      rooms,
    };
  },
};
