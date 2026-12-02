import type { QueryClient, QueryKey } from '@tanstack/react-query';

import {
  HttpStatus,
  type MeResponse,
  type RealtimeEnvelope,
  realtimeEnvelopeSchema,
  sessionRevoked,
} from '@point/shared';

import { ApiProblem, api } from '../api/client';
import { ME_QUERY_KEY } from '../session/use-me';
import type { RealtimeClient } from './client';

// The state and the rules of the page's one socket (ADR-008 · API-RT-02 · add-realtime-gateway design D10),
// kept out of React so they can be tested with a fake client and fake timers: the registry of maps, the
// dispatch of an event to the keys to invalidate, the `connect` entries after a reconnect, the refetch safety
// net (on reconnect, on focus, every 300,000 ms while the page is visible) and the session events.

/** What a `connect` entry receives: the connect is one after a disconnect. */
export interface ConnectInfo {
  readonly after_disconnect: true;
}

export interface RealtimeEventEntry {
  /** The TanStack Query keys to invalidate; only active queries refetch. */
  keys?(envelope: RealtimeEnvelope): readonly QueryKey[];
  /** A handler that gets the envelope whole (AD-RT-02 — a highlight, a toast). */
  on?(envelope: RealtimeEnvelope): void;
}

export interface RealtimeConnectEntry {
  keys?(info: ConnectInfo): readonly QueryKey[];
  on?(info: ConnectInfo): void;
}

export interface RealtimeMap {
  readonly events?: Readonly<Record<string, RealtimeEventEntry>>;
  /** Runs on every connect after a disconnect — never on the page's first connect. */
  readonly connect?: RealtimeConnectEntry;
  /** The keys refetched after a reconnect, on focus and every 5 minutes while the page is visible. */
  readonly safetyNet?: readonly QueryKey[];
}

export type RealtimeHandler = (envelope: RealtimeEnvelope) => void;

export interface RealtimeHubDeps {
  readonly queryClient: QueryClient;
  readonly createClient: () => RealtimeClient;
  /** An error of a handler or of a malformed event; the others still run. */
  readonly report: (error: unknown) => void;
  /** `/me` `session.id` of this page, or undefined while `/me` is not loaded. */
  readonly ownSessionId: () => string | undefined;
  /** `session.revoked` of this page's own session: the browser goes to the login screen with the reason. */
  readonly onOwnSessionRevoked: (reason: number) => void;
}

const SESSION_UPDATED = 'session.updated';
const SESSION_REVOKED = 'session.revoked';
const CONNECT = 'connect';
const CONNECT_ERROR = 'connect_error';

const sameKey = (a: QueryKey, b: QueryKey) => JSON.stringify(a) === JSON.stringify(b);

export class RealtimeHub {
  private readonly maps = new Set<() => RealtimeMap>();
  private readonly subscribers = new Map<string, Set<RealtimeHandler>>();
  /** Every event name somebody listens to; each is attached to the client once while it runs. */
  private readonly wanted = new Set<string>();
  private readonly attached = new Map<string, () => void>();
  private client: RealtimeClient | undefined;
  private everConnected = false;
  private ended = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly deps: RealtimeHubDeps,
    private readonly safetyNetMs: number,
  ) {}

  // ── registry ────────────────────────────────────────────────────────────────

  /** Adds a map (read each time it is used, so a re-render's new map is the one that runs); returns the removal. */
  readonly register = (read: () => RealtimeMap): (() => void) => {
    this.maps.add(read);
    for (const name of Object.keys(read().events ?? {})) this.want(name);
    return () => {
      this.maps.delete(read);
    };
  };

  /** The seam of `add-notifications-inbox`: a handler for one event name; returns the unsubscribe. */
  readonly subscribe = (eventName: string, handler: RealtimeHandler): (() => void) => {
    const set = this.subscribers.get(eventName) ?? new Set();
    set.add(handler);
    this.subscribers.set(eventName, set);
    this.want(eventName);
    return () => {
      set.delete(handler);
    };
  };

  // ── life of the page ────────────────────────────────────────────────────────

  start(): void {
    if (this.client !== undefined || this.ended) return;
    this.client = this.deps.createClient();
    this.want(SESSION_UPDATED);
    this.want(SESSION_REVOKED);
    for (const name of this.wanted) this.attach(name);
    this.listen(CONNECT, () => {
      if (this.everConnected) this.reconnected();
      this.everConnected = true;
    });
    this.listen(CONNECT_ERROR, () => {
      void this.checkSession();
    });
    document.addEventListener('visibilitychange', this.visibility);
    window.addEventListener('focus', this.resume);
    if (document.visibilityState === 'visible') this.startTimer();
    this.client.connect();
  }

  /** The page goes away (or the provider unmounts): nothing runs any more. */
  stop(): void {
    document.removeEventListener('visibilitychange', this.visibility);
    window.removeEventListener('focus', this.resume);
    this.stopTimer();
    for (const off of this.attached.values()) off();
    this.attached.clear();
    this.client?.disconnect();
    this.client = undefined;
    this.everConnected = false;
  }

  /** The session is over: stop at once and ignore whatever still arrives. */
  private end(): void {
    this.ended = true;
    this.stop();
  }

  // ── events ──────────────────────────────────────────────────────────────────

  private want(name: string): void {
    this.wanted.add(name);
    if (this.client !== undefined) this.attach(name);
  }

  private attach(name: string): void {
    if (this.client === undefined || this.attached.has(name)) return;
    this.attached.set(
      name,
      this.client.on(name, (payload) => {
        this.receive(name, payload);
      }),
    );
  }

  private listen(name: string, handler: () => void): void {
    if (this.client === undefined) return;
    this.attached.set(`lifecycle:${name}`, this.client.on(name, handler));
  }

  private receive(name: string, payload: unknown): void {
    if (this.ended) return;
    const parsed = realtimeEnvelopeSchema.loose().safeParse(payload);
    if (!parsed.success) {
      this.deps.report(new Error(`realtime event ${name} is not an envelope`));
      return;
    }
    const envelope = parsed.data;
    if (name === SESSION_UPDATED) this.invalidate([ME_QUERY_KEY]);
    if (name === SESSION_REVOKED) this.revoked(envelope);
    if (this.ended) return;
    const keys: QueryKey[] = [];
    for (const read of [...this.maps]) {
      const entry = read().events?.[name];
      if (entry === undefined) continue;
      this.guarded(() => {
        keys.push(...(entry.keys?.(envelope) ?? []));
      });
      this.guarded(() => {
        entry.on?.(envelope);
      });
    }
    this.invalidate(keys);
    for (const handler of [...(this.subscribers.get(name) ?? [])]) {
      this.guarded(() => {
        handler(envelope);
      });
    }
  }

  /** `session.revoked` ends this page only when it names this page's own session (D-AUTH-05). */
  private revoked(envelope: RealtimeEnvelope): void {
    const data = sessionRevoked.payload.safeParse(envelope.data);
    if (!data.success) {
      this.deps.report(new Error('realtime event session.revoked has no session'));
      return;
    }
    if (data.data.session_id !== this.deps.ownSessionId()) return;
    this.end();
    this.deps.onOwnSessionRevoked(data.data.revoke_reason);
  }

  // ── reconnect, focus, the 5-minute tick ─────────────────────────────────────

  /** After a disconnect: the `connect` entries run, and the safety-net keys are refetched once. */
  private reconnected(): void {
    const info: ConnectInfo = { after_disconnect: true };
    const keys: QueryKey[] = [];
    for (const read of [...this.maps]) {
      const entry = read().connect;
      if (entry === undefined) continue;
      this.guarded(() => {
        keys.push(...(entry.keys?.(info) ?? []));
      });
      this.guarded(() => {
        entry.on?.(info);
      });
    }
    this.invalidate([...keys, ...this.safetyKeys()]);
  }

  private safetyKeys(): QueryKey[] {
    return [...this.maps].flatMap((read) => [...(read().safetyNet ?? [])]);
  }

  /** The page is visible or focused again: refetch the safety net and, when the socket is down, connect at once. */
  private readonly resume = (): void => {
    if (this.ended || document.visibilityState !== 'visible') return;
    this.invalidate(this.safetyKeys());
    if (this.client?.status() === 'disconnected') this.client.connect();
    this.startTimer();
  };

  private readonly visibility = (): void => {
    if (document.visibilityState === 'visible') this.resume();
    else this.stopTimer();
  };

  private startTimer(): void {
    if (this.timer !== undefined) return;
    this.timer = setInterval(() => {
      if (!this.ended) this.invalidate(this.safetyKeys());
    }, this.safetyNetMs);
  }

  private stopTimer(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** A refusal of the handshake: one `GET /v1/me`. A 401 there is the session layer's (the login screen) and ends the socket. */
  private async checkSession(): Promise<void> {
    if (this.ended) return;
    try {
      await this.deps.queryClient.fetchQuery({
        queryKey: ME_QUERY_KEY,
        queryFn: () => api<MeResponse>('/me'),
        staleTime: 0,
        retry: false,
      });
    } catch (error) {
      if (error instanceof ApiProblem && error.status === HttpStatus.UNAUTHORIZED) this.end();
    }
  }

  // ── helpers ─────────────────────────────────────────────────────────────────

  /** Each distinct key once. */
  private invalidate(keys: readonly QueryKey[]): void {
    const distinct: QueryKey[] = [];
    for (const key of keys) if (!distinct.some((seen) => sameKey(seen, key))) distinct.push(key);
    for (const queryKey of distinct) void this.deps.queryClient.invalidateQueries({ queryKey });
  }

  private guarded(work: () => void): void {
    try {
      work();
    } catch (error) {
      this.deps.report(error);
    }
  }
}
