// The rooms of API-RT-01: one per user, one per branch, one for the company. An event names them in its
// top-level `rooms` member, never inside `payload` (add-notifications-inbox design D11 · ADR-008).
export type Room = `user:${string}` | `branch:${string}` | 'company';

export const userRoom = (userId: string): Room => `user:${userId}`;
