// The rooms of the realtime gateway (API-RT-01 · add-realtime-gateway design D2). Created by
// add-receivables task 3.6 as that design defines them (the first merge creates the file): an event
// names the rooms it is delivered to; a user room is `user:<users.id>`.

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ROOM = new RegExp(`^(?:user|branch):${UUID}$`, 'i');

export type Room = `user:${string}` | `branch:${string}` | 'company';

export const COMPANY_ROOM = 'company' satisfies Room;

export const userRoom = (userId: string): Room => `user:${userId}`;

export const branchRoom = (branchId: string): Room => `branch:${branchId}`;

/** `company`, or `user:` / `branch:` followed by a UUID. */
export const isRoom = (value: unknown): value is Room =>
  typeof value === 'string' && (value === COMPANY_ROOM || ROOM.test(value));
