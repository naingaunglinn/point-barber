import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { MAX_SOCKETS_PER_SESSION, type RealtimeEnvelope, type Room } from '@point/shared';
import type { Logger } from 'pino';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';

import { LOGGER } from '../../../common/logging/logger.js';
import {
  type ConnectedUser,
  type RealtimeMessage,
  RealtimePublisher,
  type RefreshResult,
} from './publisher.js';
import { RoomPlanner } from './room-plan.js';

// The socket side of the realtime gateway (ADR-008 · API-RT-01 / 03 · add-realtime-gateway design D1 · D7 ·
// D8 · D12 · D13): it owns the open sockets of this one process and sends to rooms, to a session, to a user.
//
// ONE API INSTANCE. Socket.IO runs on its in-memory adapter and every socket, room and counter lives in this
// process; nothing here works across two instances (ADR-008 "Revisit when", system-design §6 — a second
// instance is the trigger to add an adapter, the Postgres LISTEN/NOTIFY bridge being the first option to
// evaluate). This change adds no Redis, no Postgres adapter and no `ioredis`.

/** What a connected socket carries: who it is and the rooms the server put it in. */
export interface SocketData {
  user_id: string;
  session_id: string;
  employee_id: string;
  rooms: readonly Room[];
}

export type RealtimeServer = Server<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  SocketData
>;
export type RealtimeSocket = Socket<
  DefaultEventsMap,
  DefaultEventsMap,
  DefaultEventsMap,
  SocketData
>;

/** The first 16 hex characters of sha256(session id) — what the session guard logs, never the id (CG-OBS-03). */
export const sessionHash = (sessionId: string): string =>
  createHash('sha256').update(sessionId).digest('hex').slice(0, 16);

@Injectable()
export class SocketIoPublisher extends RealtimePublisher {
  private server: RealtimeServer | undefined;
  /** Every open socket, the one that connected first at the front (insertion order). */
  private readonly sockets = new Set<RealtimeSocket>();

  constructor(
    private readonly planner: RoomPlanner,
    @Inject(LOGGER) private readonly log: Logger,
  ) {
    super();
  }

  /** The gateway hands over the server once it exists; before that every send is a quiet no-op. */
  attach(server: RealtimeServer): void {
    this.server = server;
  }

  /** The Socket.IO server, for the tests' view of the rooms (undefined before the gateway starts). */
  get io(): RealtimeServer | undefined {
    return this.server;
  }

  get count(): number {
    return this.sockets.size;
  }

  /**
   * Registers a connected socket. At the 11th socket of one session the socket that connected first is
   * disconnected by the server (RT-2); the new one stays. Returns the sockets it dropped.
   */
  track(socket: RealtimeSocket): RealtimeSocket[] {
    this.sockets.add(socket);
    const mine = [...this.sockets].filter((s) => s.data.session_id === socket.data.session_id);
    const dropped = mine.slice(0, Math.max(0, mine.length - MAX_SOCKETS_PER_SESSION));
    for (const old of dropped) old.disconnect(true);
    return dropped;
  }

  untrack(socket: RealtimeSocket): void {
    this.sockets.delete(socket);
  }

  override publish(message: RealtimeMessage): void {
    // One copy per socket, however many of the rooms it is in (Socket.IO sends to the union once).
    this.server?.to([...message.rooms]).emit(message.envelope.event, message.envelope);
  }

  override sendToSession(sessionId: string, envelope: RealtimeEnvelope): void {
    for (const socket of this.sockets) {
      if (socket.data.session_id === sessionId) socket.emit(envelope.event, envelope);
    }
  }

  override disconnectSession(sessionId: string): void {
    // `disconnect(true)` closes the connection after what was written has been flushed.
    for (const socket of [...this.sockets]) {
      if (socket.data.session_id === sessionId) socket.disconnect(true);
    }
  }

  override disconnectUsers(userIds: readonly string[]): void {
    const users = new Set(userIds);
    for (const socket of [...this.sockets]) {
      if (users.has(socket.data.user_id)) socket.disconnect(true);
    }
  }

  override connectedUsers(): readonly ConnectedUser[] {
    const users = new Map<string, { employee_id: string; sockets: number }>();
    for (const { data } of this.sockets) {
      const user = users.get(data.user_id);
      if (user === undefined)
        users.set(data.user_id, { employee_id: data.employee_id, sockets: 1 });
      else user.sockets += 1;
    }
    return [...users].map(([user_id, user]) => ({ user_id, ...user }));
  }

  override async refreshUser(userId: string): Promise<RefreshResult> {
    const mine = [...this.sockets].filter((socket) => socket.data.user_id === userId);
    const [first] = mine;
    if (first === undefined) return { sockets: 0, joined: 0, left: 0, failed: false };
    let planned: readonly Room[];
    try {
      planned = await this.planner.planFor(userId, first.data.employee_id);
    } catch (error) {
      // Fail closed: a stale room must not outlive the failure. One line, no grants (CG-OBS-03).
      this.log.error({ err: error instanceof Error ? error.name : 'unknown' }, 'rt.refresh failed');
      for (const socket of mine) socket.disconnect(true);
      return { sockets: mine.length, joined: 0, left: 0, failed: true };
    }
    let joined = 0;
    let left = 0;
    for (const socket of mine) {
      const before = new Set(socket.data.rooms);
      const after = new Set(planned);
      for (const room of after) {
        if (!before.has(room)) {
          await socket.join(room);
          joined += 1;
        }
      }
      for (const room of before) {
        if (!after.has(room)) {
          await socket.leave(room);
          left += 1;
        }
      }
      socket.data.rooms = planned;
    }
    return { sockets: mine.length, joined, left, failed: false };
  }
}
