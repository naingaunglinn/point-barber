import { request } from 'node:http';
import type { AddressInfo } from 'node:net';

import { type Socket, io } from 'socket.io-client';

import { AppConfig } from '../../src/common/config/config.js';
import { SocketIoPublisher } from '../../src/modules/platform/realtime/socket-io-publisher.js';
import type { TestApp } from './test-app.js';

// add-realtime-gateway — the tests' side of the socket: a listening application, a raw handshake request
// (the status and the problem body that a socket.io-client cannot read), a client with the cookie and the
// Origin header, and the server's view of a socket's rooms.

/** Starts listening on a free port; the URL of the application. */
export async function listening(t: TestApp): Promise<string> {
  await t.app.listen(0, '127.0.0.1');
  const address = t.app.getHttpServer().address() as AddressInfo;
  return `http://127.0.0.1:${String(address.port)}`;
}

export interface Reply {
  readonly status: number;
  readonly type: string | undefined;
  readonly body: Record<string, unknown>;
}

/** `GET /rt/?EIO=4&transport=polling` with the given headers — the Engine.IO handshake as plain HTTP. */
export function handshake(
  url: string,
  headers: Record<string, string>,
  path = '/rt/?EIO=4&transport=polling',
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request(`${url}${path}`, { headers }, (res) => {
      let text = '';
      res.on('data', (chunk: Buffer) => {
        text += chunk.toString();
      });
      res.on('end', () => {
        let body: Record<string, unknown> = {};
        try {
          body = JSON.parse(text.startsWith('0{') ? text.slice(1) : text) as Record<
            string,
            unknown
          >;
        } catch {
          body = { raw: text };
        }
        resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'], body });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

export interface Seen {
  readonly event: string;
  readonly envelope: unknown;
}

export interface Client {
  readonly socket: Socket;
  /** Every event the server sent, in order (the event name and its one argument). */
  readonly seen: Seen[];
  /** The `disconnect` reason once the server closed it. */
  reason: string | undefined;
}

export interface ConnectOptions {
  readonly cookie?: string;
  /** The Origin header; `null` sends none. Default: the staff app. */
  readonly origin?: string | null;
  readonly auth?: Record<string, unknown>;
  readonly transports?: ('polling' | 'websocket')[];
}

/** Connects a client; rejects with the `connect_error` of a refusal. */
export function connect(t: TestApp, url: string, options: ConnectOptions = {}): Promise<Client> {
  const origin =
    options.origin === undefined ? t.app.get(AppConfig).env.APP_ORIGIN : options.origin;
  const socket = io(url, {
    path: '/rt',
    forceNew: true,
    reconnection: false,
    timeout: 4000,
    transports: options.transports ?? ['polling'],
    auth: options.auth ?? { client: 'point-app' },
    extraHeaders: {
      ...(options.cookie === undefined ? {} : { cookie: options.cookie }),
      ...(origin === null ? {} : { origin }),
    },
  });
  const client: Client = { socket, seen: [], reason: undefined };
  socket.onAny((event: string, envelope: unknown) => {
    client.seen.push({ event, envelope });
  });
  socket.on('disconnect', (reason) => {
    client.reason = reason;
  });
  return new Promise((resolve, reject) => {
    socket.once('connect', () => {
      resolve(client);
    });
    socket.once('connect_error', (error) => {
      socket.close();
      reject(error);
    });
  });
}

/** The message of the `connect_error` of a refused client. */
export async function refusal(
  t: TestApp,
  url: string,
  options: ConnectOptions = {},
): Promise<string> {
  try {
    (await connect(t, url, options)).socket.close();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error('the connection was accepted');
}

/** Polls until `check` is true (an event or a close has reached the client); fails after `ms`. */
export async function until(check: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out waiting for the socket');
    await new Promise((done) => setTimeout(done, 15));
  }
}

/** Gives events that must NOT arrive a moment to arrive. */
export const settle = (ms = 250): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** The rooms the server put the client's socket in (its own id room left out), sorted. */
export async function roomsOf(t: TestApp, client: Client): Promise<string[]> {
  const server = t.app.get(SocketIoPublisher).io;
  const sockets = (await server?.fetchSockets()) ?? [];
  const mine = sockets.find((socket) => socket.id === client.socket.id);
  return [...(mine?.rooms ?? [])].filter((room) => room !== mine?.id).sort();
}

export const namesOf = (client: Client): string[] => client.seen.map((seen) => seen.event);
