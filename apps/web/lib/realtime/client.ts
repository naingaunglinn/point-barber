import { type ManagerOptions, type SocketOptions, io } from 'socket.io-client';

import {
  RT_RECONNECT_DELAY_MAX_MS,
  RT_RECONNECT_DELAY_MS,
  RT_RECONNECT_RANDOMIZATION,
} from '@point/shared';

// The realtime client of the staff app (ADR-008 action item 3 · API-RT-01 · add-realtime-gateway design
// D10 · CG-ARCH-05): the interface the provider talks to, its Socket.IO implementation and the fake the
// component tests use. This is the only file that imports the SDK.

/** `idle` = never started or stopped on purpose; the others follow the socket. */
export type RealtimeStatus = 'idle' | 'connecting' | 'connected' | 'disconnected';

/** The three connection events of the socket; every other name is an event of the catalogue. */
export type RealtimeLifecycle = 'connect' | 'disconnect' | 'connect_error';

export interface RealtimeClient {
  /**
   * Connects now. While a reconnect waits for its delay it is made at once and the back-off starts again
   * from its first delay (API-RT-02 — the iPhone app comes back from the background).
   */
  connect(): void;
  /** Stops for good: the socket is closed and no attempt follows until `connect()` is called again. */
  disconnect(): void;
  /** `name` is an event name of the catalogue or a lifecycle name; returns the unsubscribe. */
  on(name: string, handler: (payload: unknown) => void): () => void;
  status(): RealtimeStatus;
}

/**
 * The options of the socket (RT-4 ★, design D10): Engine.IO path `/rt` on the page's own origin (the cookie
 * goes with it), the `auth.client` the handshake checks, and exponential back-off with no limit of attempts —
 * the numbers are the named constants of `packages/shared`.
 *
 * WebSocket only (owner 07/Dec/2026; departs from design D6, polling first): a browser sends no `Origin` on a
 * same-origin polling GET, so the handshake guard's Origin check (API-RT-01) refused every polling handshake and
 * the socket never opened. The WebSocket handshake always carries `Origin`. A failed upgrade is still a
 * `connect_error`, so the provider's `/me` check on it is unchanged.
 */
export const REALTIME_SOCKET_OPTIONS = {
  path: '/rt',
  transports: ['websocket'],
  auth: { client: 'point-app' },
  autoConnect: false,
  reconnection: true,
  reconnectionAttempts: Number.POSITIVE_INFINITY,
  reconnectionDelay: RT_RECONNECT_DELAY_MS,
  reconnectionDelayMax: RT_RECONNECT_DELAY_MAX_MS,
  randomizationFactor: RT_RECONNECT_RANDOMIZATION,
} satisfies Partial<ManagerOptions & SocketOptions>;

/** The Socket.IO implementation. The server emits each envelope under its event name (A3 departure). */
export function createRealtimeClient(): RealtimeClient {
  const socket = io(REALTIME_SOCKET_OPTIONS);
  let state: RealtimeStatus = 'idle';
  const follow = (next: RealtimeStatus) => () => {
    state = next;
  };
  socket.on('connect', follow('connected'));
  socket.on('disconnect', follow('disconnected'));
  socket.on('connect_error', follow('disconnected'));
  return {
    connect() {
      if (socket.connected) return;
      // Closing the manager forgets the delay already grown; `connect()` then opens at once.
      if (state !== 'idle') socket.disconnect();
      state = 'connecting';
      socket.connect();
    },
    disconnect() {
      state = 'idle';
      socket.disconnect();
    },
    on(name, handler) {
      const listener = (...args: unknown[]) => {
        handler(args[0]);
      };
      socket.on(name, listener);
      return () => {
        socket.off(name, listener);
      };
    },
    status: () => state,
  };
}

/** A client that opens no socket: the tests say what happened (`connected()`, `emit()` …). */
export class FakeRealtimeClient implements RealtimeClient {
  /** How often `connect()` / `disconnect()` were called. */
  connects = 0;
  disconnects = 0;
  private state: RealtimeStatus = 'idle';
  private readonly handlers = new Map<string, Set<(payload: unknown) => void>>();

  connect(): void {
    this.connects += 1;
    if (this.state !== 'connected') this.state = 'connecting';
  }

  disconnect(): void {
    this.disconnects += 1;
    this.state = 'idle';
  }

  on(name: string, handler: (payload: unknown) => void): () => void {
    const set = this.handlers.get(name) ?? new Set();
    set.add(handler);
    this.handlers.set(name, set);
    return () => {
      set.delete(handler);
    };
  }

  status(): RealtimeStatus {
    return this.state;
  }

  /** The names that have a listener now. */
  listening(): string[] {
    return [...this.handlers].filter(([, set]) => set.size > 0).map(([name]) => name);
  }

  /** The server sent `payload` under `name`. */
  emit(name: string, payload?: unknown): void {
    for (const handler of [...(this.handlers.get(name) ?? [])]) handler(payload);
  }

  connected(): void {
    this.state = 'connected';
    this.emit('connect');
  }

  droppedByNetwork(): void {
    this.state = 'disconnected';
    this.emit('disconnect', 'transport close');
  }

  refused(): void {
    this.state = 'disconnected';
    this.emit('connect_error', new Error('xhr poll error'));
  }
}
