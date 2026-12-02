import type { SessionUpdateReason } from './events.js';
import { type Room, userRoom } from './rooms.js';

// The one builder of `session.updated` (Part 1 §11 · API-RT-03 · P1-RULE-05 · P1-RULE-06): to the sockets of
// one user. A change that must tell several users collects one event per user — never one event with several
// `user:` rooms. Its call sites belong to the changes that build those endpoints.

export interface SessionUpdatedEvent {
  readonly name: 'session.updated';
  readonly payload: { readonly reason: SessionUpdateReason };
  readonly rooms: readonly [Room];
}

export function sessionUpdated(userId: string, reason: SessionUpdateReason): SessionUpdatedEvent {
  return { name: 'session.updated', payload: { reason }, rooms: [userRoom(userId)] };
}
