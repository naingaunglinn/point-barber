import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { RateLimiter, SocketSessions } from '../src/modules/platform/index.js';
import { RegisteredGrantSource } from '../src/modules/platform/settings/ports.js';
import {
  type Client,
  connect,
  handshake,
  listening,
  namesOf,
  refusal,
  roomsOf,
  settle,
  until,
} from './helpers/realtime.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-realtime-gateway tasks 3.2 and 3.4 — the handshake matrix, the `auth.client` check, the session cap,
// the 10-socket and message-size limits, the log lines (API-RT-01 · API-AUTH-01 / 02 · ADR-005 · API-LIM-03 ·
// RT-2 · RT-3 · RT-5). Real PostgreSQL, a started application and socket.io-client, on both transports.
const mmt = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
const ON = {
  enabled: true,
  until: '2026-10-05T22:00:00+06:30',
  message_mm: 'ဆာဗာ ပြင်နေပါတယ်',
  message_en: 'Server update',
};

let s: SeededApp;
let url: string;
let origin: string;
const open: Client[] = [];
const staff = (who: Parameters<SeededApp['signIn']>[0]) => s.signIn(who);
const join = async (cookie: string, extra: Parameters<typeof connect>[2] = {}) => {
  const client = await connect(s, url, { cookie, ...extra });
  open.push(client);
  return client;
};

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'), { realtime: 'socket' });
  url = await listening(s);
  origin = 'https://app.point.test';
});
afterAll(async () => {
  for (const client of open) client.socket.close();
  await s.close();
});

describe('add-realtime-gateway · platform-runtime · the log lines', () => {
  it('Scenario: Two phones connect — two rt.connect lines, no secret; One disconnects', async () => {
    const aung = await staff('E004');
    const min = await staff('E005');
    const first = await join(aung.cookie);
    const second = await join(min.cookie);
    const lines = s.logs.filter(
      (line) => line['msg'] === 'rt.connect' || line['msg'] === 'rt.disconnect',
    );
    const connects = lines.filter((line) => line['msg'] === 'rt.connect');
    expect(connects.map((line) => line['connected_sockets'])).toStrictEqual([1, 2]);
    expect(String(connects[0]?.['session'])).toMatch(/^[0-9a-f]{16}$/);
    const text = JSON.stringify(s.logs);
    for (const secret of [
      aung.token,
      min.token,
      aung.sessionId,
      'aung@point.test',
      'min@point.test',
    ]) {
      expect(text).not.toContain(secret);
    }
    second.socket.close();
    first.socket.close();
    await until(() => s.logs.filter((line) => line['msg'] === 'rt.disconnect').length === 2);
    const gone = s.logs.filter((line) => line['msg'] === 'rt.disconnect');
    expect(gone.map((line) => line['connected_sockets'])).toStrictEqual([1, 0]);
  });
});

describe('add-realtime-gateway · platform-runtime · handshake authentication and Origin', () => {
  it('Scenario: No cookie / An unknown token / A planted second cookie: 401 unauthenticated', async () => {
    const one = await handshake(url, { origin });
    expect([one.status, one.type, one.body['code']]).toStrictEqual([
      401,
      'application/problem+json',
      'unauthenticated',
    ]);
    expect(one.body['request_id']).toEqual(expect.any(String));
    const unknown = await handshake(url, { origin, cookie: `point_session=${'A'.repeat(43)}` });
    expect([unknown.status, unknown.body['code']]).toStrictEqual([401, 'unauthenticated']);
    const { cookie } = await staff('E004');
    const planted = await handshake(url, {
      origin,
      cookie: `${cookie}; point_session=${'B'.repeat(43)}`,
    });
    expect([planted.status, planted.body['code']]).toStrictEqual([401, 'unauthenticated']);
  });

  it('Scenario: A revoked session — 401 session_revoked with reason 1', async () => {
    const { cookie, sessionId } = await staff('E004');
    await s.prisma.user_sessions.update({
      where: { id: sessionId },
      data: { revoked_at: mmt('2026-10-05T09:00:00'), revoke_reason: 1 },
    });
    const reply = await handshake(url, { origin, cookie });
    expect([reply.status, reply.body['code'], reply.body['reason']]).toStrictEqual([
      401,
      'session_revoked',
      1,
    ]);
  });

  it('Scenario: A deactivated account — 401 session_revoked with reason 4', async () => {
    const { cookie } = await staff('E009');
    const reply = await handshake(url, { origin, cookie });
    expect([reply.status, reply.body['code'], reply.body['reason']]).toStrictEqual([
      401,
      'session_revoked',
      4,
    ]);
  });

  it('Scenario: A page on another origin / no Origin — 403 csrf before the session is looked up', async () => {
    const { cookie } = await staff('E004');
    const lookups = vi.spyOn(s.app.get(SocketSessions), 'resolve');
    const other = await handshake(url, { origin: 'https://point.test', cookie });
    const none = await handshake(url, { cookie });
    const unknown = await handshake(url, { origin: 'https://point.test' });
    expect([other, none, unknown].map((r) => [r.status, r.body['code']])).toStrictEqual([
      [403, 'csrf'],
      [403, 'csrf'],
      [403, 'csrf'],
    ]);
    expect(lookups).not.toHaveBeenCalled();
    lookups.mockRestore();
  });

  it('Scenario: The right origin without the custom header passes this check', async () => {
    const { cookie } = await staff('E004');
    const client = await join(cookie);
    expect(client.socket.connected).toBe(true);
  });

  it('Scenario: The websocket transport is refused the same way (no readable status — the connection fails)', async () => {
    const { cookie } = await staff('E004');
    const dead = await staff('E004');
    await s.prisma.user_sessions.update({
      where: { id: dead.sessionId },
      data: { revoked_at: mmt('2026-10-05T09:00:00'), revoke_reason: 1 },
    });
    const websocket = { transports: ['websocket' as const] };
    await expect(refusal(s, url, { ...websocket })).resolves.toBeTypeOf('string');
    await expect(refusal(s, url, { ...websocket, cookie: dead.cookie })).resolves.toBeTypeOf(
      'string',
    );
    await expect(refusal(s, url, { ...websocket, cookie, origin: null })).resolves.toBeTypeOf(
      'string',
    );
    await expect(
      refusal(s, url, { ...websocket, cookie, origin: 'https://point.test' }),
    ).resolves.toBeTypeOf('string');
    const ok = await join(cookie, websocket);
    expect(ok.socket.io.engine.transport.name).toBe('websocket');
  });

  it('Scenario: The default Socket.IO path is not the gateway’s', async () => {
    const reply = await handshake(url, { origin }, '/socket.io/?EIO=4&transport=polling');
    expect([reply.status, reply.body['code']]).toStrictEqual([404, 'not_found']);
    expect(reply.body).not.toHaveProperty('sid');
  });
});

describe('add-realtime-gateway · platform-runtime · the auth.client payload', () => {
  it('Scenario: The payload is missing / names another client — connect_error csrf', async () => {
    const { cookie } = await staff('E004');
    expect(await refusal(s, url, { cookie, auth: {} })).toBe('csrf');
    expect(await refusal(s, url, { cookie, auth: { client: 'curl' } })).toBe('csrf');
  });
});

describe('add-realtime-gateway · platform-runtime · a handshake counts as one request of the session cap', () => {
  it('Scenario: The 600th handshake in a minute is accepted, the 601st is 429 and reads no grants', async () => {
    const { cookie, sessionId } = await staff('E004');
    const limiter = s.app.get(RateLimiter);
    for (let n = 0; n < 599; n += 1) limiter.hit('session', sessionId, 600, 60);
    await join(cookie);
    const grants = vi.spyOn(s.app.get(RegisteredGrantSource), 'rowsFor');
    const refused = await handshake(url, { origin, cookie });
    expect([refused.status, refused.body['code']]).toStrictEqual([429, 'rate_limited']);
    expect(Number(refused.body['retry_after'])).toBeGreaterThanOrEqual(1);
    expect(grants).not.toHaveBeenCalled();
    grants.mockRestore();
  });
});

describe('add-realtime-gateway · platform-runtime · limits', () => {
  it('Scenario: The 10th socket stays, the 11th drops the first; another device is not counted', async () => {
    const phone = await staff('E004');
    const laptop = await staff('E004');
    const laptopSocket = await join(laptop.cookie);
    const tabs: Client[] = [];
    for (let n = 0; n < 10; n += 1) tabs.push(await join(phone.cookie));
    await settle(100);
    expect(tabs.every((tab) => tab.socket.connected)).toBe(true);
    tabs.push(await join(phone.cookie));
    await until(() => tabs[0]?.reason !== undefined);
    expect(tabs[0]?.reason).toBe('io server disconnect');
    expect(tabs.slice(1).every((tab) => tab.socket.connected)).toBe(true);
    expect(laptopSocket.socket.connected).toBe(true);
  });

  it('Scenario: A client emits an event — his rooms and the server do not change', async () => {
    const { cookie } = await staff('E004');
    const client = await join(cookie);
    const before = await roomsOf(s, client);
    client.socket.emit('join', { room: 'branch:other' });
    client.socket.emit('subscribe', ['company']);
    await settle();
    expect(await roomsOf(s, client)).toStrictEqual(before);
    expect(before).toHaveLength(2);
    expect(before.some((room) => room === `branch:${B3}`)).toBe(true);
    expect(namesOf(client)).toStrictEqual([]);
  });

  it('Scenario: A packet over the limit closes the connection', async () => {
    const { cookie } = await staff('E005');
    const client = await join(cookie, { transports: ['websocket'] });
    client.socket.emit('big', 'x'.repeat(1100));
    await until(() => client.reason !== undefined);
    expect(client.socket.connected).toBe(false);
  });
});

describe('add-realtime-gateway · platform-runtime · the handshake applies the maintenance step', () => {
  const put = async (who: Parameters<SeededApp['signIn']>[0], body: object) => {
    const { cookie } = await staff(who);
    return s.http.put('/api/v1/system/maintenance').set('Cookie', cookie).send(body);
  };

  it('Scenario: A barber during maintenance is 503; the admin passes; after OFF he is accepted', async () => {
    expect((await put('E001', ON)).status).toBe(200);
    const aung = await staff('E004');
    const barber = await handshake(url, { origin, cookie: aung.cookie });
    expect([barber.status, barber.body['code']]).toStrictEqual([503, 'maintenance']);
    expect(barber.body['context']).toMatchObject({ message_en: 'Server update' });
    const admin = await staff('E001');
    const kyawzin = await join(admin.cookie);
    expect(kyawzin.socket.connected).toBe(true);
    expect((await put('E001', { enabled: false })).status).toBe(200);
    expect((await join(aung.cookie)).socket.connected).toBe(true);
  });
});
