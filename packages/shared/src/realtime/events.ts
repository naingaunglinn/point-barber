import { z } from 'zod';

import { EmployeeReceivableStatus } from '../constants/status.js';
import { NotificationCategory } from '../shapes.js';
import { codeOf } from '../schemas/wire.js';

// The realtime event catalogue (API-RT-02 · add-realtime-gateway design D3). Created by add-receivables
// task 1.5 with `defineRealtimeEvent` and the one row of this change as add-realtime-gateway defines
// them (the first merge creates the file); the other entries come with their changes.

/** What an entry says about the envelope's `entity_type` / `entity_id` (design D3); null = none. */
export interface RealtimeEntity {
  readonly type: string;
  readonly id_member: string;
}

export interface RealtimeEventEntry<Shape extends z.ZodRawShape = z.ZodRawShape> {
  readonly name: string;
  readonly payload: z.ZodObject<Shape, z.core.$strict>;
  readonly entity: RealtimeEntity | null;
}

export function defineRealtimeEvent<Shape extends z.ZodRawShape>(entry: {
  name: string;
  payload: z.ZodObject<Shape, z.core.$strict>;
  entity: RealtimeEntity | null;
}): RealtimeEventEntry<Shape> {
  return entry;
}

/**
 * Part 5 §15 · P5-RULE-19: a receivable was issued, changed, repaid or cancelled. Ids and status only —
 * no amount, no reason: the client refetches the authorised resource.
 */
export const receivableChanged = defineRealtimeEvent({
  name: 'receivable.changed',
  payload: z.strictObject({
    receivable_id: z.uuid(),
    employee_id: z.uuid(),
    status: codeOf(EmployeeReceivableStatus),
  }),
  entity: { type: 'employee_receivables', id_member: 'receivable_id' },
});

/**
 * Part 8 �15 � add-notifications-inbox D11: the bell of one user changed. One event per user, to the room
 * `user:<id>` (`rooms` of the DomainEvent, never in the payload); counts and ids only, no text.
 */
export const notificationCreated = defineRealtimeEvent({
  name: 'notification.created',
  payload: z.strictObject({
    notification_id: z.uuid(),
    type_code: z.string(),
    category: codeOf(NotificationCategory),
    unread_count: z.int().min(0),
    toast: z.boolean(),
  }),
  entity: null,
});

export const notificationUpdated = defineRealtimeEvent({
  name: 'notification.updated',
  payload: z.strictObject({
    notification_id: z.uuid(),
    change: z.enum(['read', 'deleted']),
    unread_count: z.int().min(0),
  }),
  entity: null,
});

export const notificationReadAll = defineRealtimeEvent({
  name: 'notification.read_all',
  payload: z.strictObject({ unread_count: z.int().min(0) }),
  entity: null,
});

export const REALTIME_EVENTS = [
  receivableChanged,
  notificationCreated,
  notificationUpdated,
  notificationReadAll,
] as const;
