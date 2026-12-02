import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  RT_RECONNECT_DELAY_MAX_MS,
  RT_RECONNECT_DELAY_MS,
  RT_RECONNECT_RANDOMIZATION,
} from '@point/shared';

// add-realtime-gateway task 6.1 — "Reconnect with exponential back-off, no attempt limit" (RT-4 ★ · ADR-008):
// the constants of the back-off reach the SDK, and the socket path and the `auth.client` payload are the ones
// the gateway's handshake checks. The page's tests use the fake client; this file reads the real one.
const socket = vi.hoisted(() => ({
  connected: false,
  on: vi.fn(),
  off: vi.fn(),
  connect: vi.fn(),
  disconnect: vi.fn(),
}));
const io = vi.hoisted(() => vi.fn((_options: unknown) => socket));
vi.mock('socket.io-client', () => ({ io }));

const { REALTIME_SOCKET_OPTIONS, createRealtimeClient } =
  await vi.importActual<typeof import('./client')>('./client');

beforeEach(() => {
  vi.clearAllMocks();
  socket.connected = false;
});

describe('the Socket.IO client', () => {
  it('Scenario: The API restarts — exponential back-off from 1,000 ms to 30,000 ms, ±50 %, no attempt limit', () => {
    createRealtimeClient();
    expect(io).toHaveBeenCalledWith(REALTIME_SOCKET_OPTIONS);
    expect(REALTIME_SOCKET_OPTIONS).toMatchObject({
      reconnection: true,
      reconnectionAttempts: Number.POSITIVE_INFINITY,
      reconnectionDelay: RT_RECONNECT_DELAY_MS,
      reconnectionDelayMax: RT_RECONNECT_DELAY_MAX_MS,
      randomizationFactor: RT_RECONNECT_RANDOMIZATION,
    });
    expect([RT_RECONNECT_DELAY_MS, RT_RECONNECT_DELAY_MAX_MS, RT_RECONNECT_RANDOMIZATION]).toStrictEqual(
      [1_000, 30_000, 0.5],
    );
  });

  it('Scenario: Ko Aung connects — Engine.IO path /rt and auth.client point-app', () => {
    createRealtimeClient();
    expect(REALTIME_SOCKET_OPTIONS).toMatchObject({ path: '/rt', auth: { client: 'point-app' } });
  });

  it('connect() closes the waiting manager first, so the back-off starts again; a connected socket is left alone', () => {
    const client = createRealtimeClient();
    client.connect();
    expect(socket.disconnect).not.toHaveBeenCalled();
    expect(socket.connect).toHaveBeenCalledTimes(1);
    client.connect();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
    expect(socket.connect).toHaveBeenCalledTimes(2);
    socket.connected = true;
    client.connect();
    expect(socket.connect).toHaveBeenCalledTimes(2);
  });

  it('a close by the server is answered by one new attempt (Socket.IO does not make it itself)', () => {
    createRealtimeClient();
    const onDisconnect = socket.on.mock.calls.find(([name]) => name === 'disconnect')?.[1] as (
      reason: string,
    ) => void;
    onDisconnect('transport close');
    expect(socket.connect).not.toHaveBeenCalled();
    onDisconnect('io server disconnect');
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });
});
