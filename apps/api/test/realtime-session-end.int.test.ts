import { RevokeReason, branchRoom, sessionUpdated, userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { SessionService } from '../src/modules/auth/index.js';
import { SocketIoPublisher } from '../src/modules/platform/realtime/socket-io-publisher.js';
import {
  type Client,
  connect,
  handshake,
  listening,
  namesOf,
  settle,
  until,
} from './helpers/realtime.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-realtime-gateway tasks 4.2, 4.3, 4.6, 4.7 — coalescing with two Today sockets, `session.revoked`, the
// single-instance adapter and the maintenance cut, with real sockets (API-RT-01 · ADR-008 · Part 1 §11 ·
// P1-RULE-15 · D-AUTH-05 · RT-1 · RT-12 · API-AUTH-06).
const mmt = (local: string) => new Date(`${local}+06:30`);
const { B3 } = FIXTURE_IDS.branches;
const user = (who: FixturePerson) => FIXTURE_IDS.users[who];
const ON = {
  enabled: true,
  until: '2026-10-05T22:00:00+06:30',
  message_mm: 'ဆာဗာ',
  message_en: 'Server update',
};

let s: SeededApp;
let url: string;
let origin: string;
const open: Client[] = [];
const join = async (cookie: string) => {
  const client = await connect(s, url, { cookie });
  open.push(client);
  return client;
};
const run = (work: () => Promise<void>) => s.app.get(TransactionRunner).run(work);
const publish = async (...events: DomainEvent[]) => {
  await run(async () => {
    for (const event of events) s.app.get(DomainEvents).collect(event);
    await Promise.resolve();
  });
  await s.app.get(BackgroundTasks).drain();
};
const visit = (name: string, extra: Record<string, unknown> = {}): DomainEvent => ({
  name,
  payload: {
    visit_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13',
    sale_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14',
    branch_id: B3,
    actor_user_id: user('E004'),
    ...extra,
  },
  rooms: [branchRoom(B3), userRoom(user('E004'))],
});
const saleUpdated = (change: string): DomainEvent => ({
  name: 'sale.updated',
  payload: {
    sale_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14',
    visit_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13',
    branch_id: B3,
    change,
    actor_user_id: user('E004'),
  },
  rooms: [branchRoom(B3), userRoom(user('E004'))],
});
beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'), { realtime: 'socket' });
  url = await listening(s);
  origin = 'https://app.point.test';
});
afterAll(async () => {
  for (const client of open) client.socket.close();
  await s.close();
});

describe('add-realtime-gateway · platform-runtime · one API instance, in-memory adapter, no Redis', () => {
  it('Scenario: The adapter in use is the default in-memory one', () => {
    const io = s.app.get(SocketIoPublisher).io;
    expect(io?.of('/').adapter.constructor.name).toBe('Adapter');
  });
});

describe('add-realtime-gateway · notifications · visit.* and sale.* for one branch leave at most once per second', () => {
  it('Scenario: Three events in 600 ms — the first at once, the newest of the others after the second', async () => {
    const aung = await join((await s.signIn('E004')).cookie);
    const hnin = await join((await s.signIn('E002')).cookie);
    await publish(
      visit('visit.started', {
        performed_by_employee_id: FIXTURE_IDS.employees.E004,
        started_at: '2026-10-05T10:05:00+06:30',
        is_late_entry: false,
        proxy_reason: null,
      }),
    );
    await until(() => namesOf(hnin).length === 1);
    await publish(saleUpdated('lines'));
    await publish(saleUpdated('payments'));
    await settle(300);
    expect(namesOf(hnin)).toStrictEqual(['visit.started']);
    s.clock?.set(mmt('2026-10-05T10:00:01'));
    await until(() => namesOf(hnin).length === 2 && namesOf(aung).length === 2, 3000);
    await settle(200);
    expect(namesOf(hnin)).toStrictEqual(['visit.started', 'sale.updated']);
    expect(JSON.stringify(hnin.seen[1])).toContain('payments');
    expect(JSON.stringify(hnin.seen[1])).not.toContain('lines');
  });
});

describe('add-realtime-gateway · notifications · session.revoked ends the sockets of the revoked session', () => {
  it('Scenario: Sign-out on the phone — the phone gets the event and is closed; the laptop is untouched', async () => {
    const phone = await s.signIn('E004');
    const laptop = await s.signIn('E004');
    const phoneSocket = await join(phone.cookie);
    const laptopSocket = await join(laptop.cookie);
    const res = await s.http.post('/api/v1/auth/logout').set('Cookie', phone.cookie);
    expect(res.status).toBe(204);
    await s.app.get(BackgroundTasks).drain();
    await until(() => phoneSocket.reason !== undefined);
    expect(phoneSocket.seen).toStrictEqual([
      expect.objectContaining({
        event: 'session.revoked',
        envelope: expect.objectContaining({
          event: 'session.revoked',
          data: { session_id: phone.sessionId, revoke_reason: 1 },
        }),
      }),
    ]);
    await settle();
    expect([laptopSocket.socket.connected, namesOf(laptopSocket)]).toStrictEqual([true, []]);
  });

  it('Scenario: Revoke all by an admin — each socket gets its own session and reason 3', async () => {
    const first = await s.signIn('E005');
    const second = await s.signIn('E005');
    const a = await join(first.cookie);
    const b = await join(second.cookie);
    for (const session of [first, second]) {
      await s.app.get(TransactionRunner).run(async (t) => {
        await s.app
          .get(SessionService)
          .revoke(t, session.sessionId, RevokeReason.ADMIN_REVOKE_ALL, user('E001'));
      });
    }
    await s.app.get(BackgroundTasks).drain();
    await until(() => a.reason !== undefined && b.reason !== undefined);
    expect(a.seen[0]?.envelope).toMatchObject({
      data: { session_id: first.sessionId, revoke_reason: 3 },
    });
    expect(b.seen[0]?.envelope).toMatchObject({
      data: { session_id: second.sessionId, revoke_reason: 3 },
    });
  });

  it('Scenario: A deactivated employee — reason 4, and the next handshake is refused with reason 4', async () => {
    const thura = await s.signIn('E007');
    const socket = await join(thura.cookie);
    await s.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees.E007 },
      data: { status: 0 },
    });
    await s.prisma.users.update({ where: { id: user('E007') }, data: { status: 0 } });
    await s.app.get(TransactionRunner).run(async (t) => {
      await s.app
        .get(SessionService)
        .revoke(t, thura.sessionId, RevokeReason.ACCOUNT_INACTIVE, user('E001'));
    });
    await s.app.get(BackgroundTasks).drain();
    await until(() => socket.reason !== undefined);
    expect(socket.seen[0]?.envelope).toMatchObject({ data: { revoke_reason: 4 } });
    const again = await handshake(url, { origin, cookie: thura.cookie });
    expect([again.status, again.body['code'], again.body['reason']]).toStrictEqual([
      401,
      'session_revoked',
      4,
    ]);
  });

  it('Scenario: A rolled-back revoke — nothing is published and the socket stays', async () => {
    const phone = await s.signIn('E004');
    const socket = await join(phone.cookie);
    await expect(
      s.app.get(TransactionRunner).run(async (t) => {
        await s.app
          .get(SessionService)
          .revoke(t, phone.sessionId, RevokeReason.LOGOUT, user('E004'));
        throw new Error('rolled back');
      }),
    ).rejects.toThrow('rolled back');
    await s.app.get(BackgroundTasks).drain();
    await settle();
    expect([socket.socket.connected, namesOf(socket)]).toStrictEqual([true, []]);
  });
});

describe('add-realtime-gateway · platform-runtime · turning maintenance on closes the open sockets of non-admins', () => {
  const put = async (body: object) => {
    const { cookie } = await s.signIn('E001');
    const res = await s.http.put('/api/v1/system/maintenance').set('Cookie', cookie).send(body);
    await s.app.get(BackgroundTasks).drain();
    return res;
  };

  it('Scenario: A socket already open when maintenance turns on / An admin’s open socket stays', async () => {
    for (const client of open) client.socket.close();
    await settle(400);
    const admin = await join((await s.signIn('E001')).cookie);
    const aung = await join((await s.signIn('E004')).cookie);
    s.logs.length = 0;
    // A settings.changed for another key closes nobody.
    await publish({ name: 'settings.changed', payload: { key: 'shop.name', branch_id: null } });
    expect(aung.socket.connected).toBe(true);

    expect((await put(ON)).status).toBe(200);
    await until(() => aung.reason !== undefined);
    expect(aung.seen).toStrictEqual([]);
    expect(admin.socket.connected).toBe(true);
    await publish(sessionUpdated(user('E001'), 'flag_changed'));
    await until(() => namesOf(admin).length === 1);

    const line = s.logs.find((entry) => entry['msg'] === 'rt.maintenance_cut');
    expect(line).toMatchObject({ users: 2, sockets_closed: 1, sockets_kept: 1 });
    expect(JSON.stringify(line)).not.toContain(user('E004'));

    const refused = await handshake(url, { origin, cookie: (await s.signIn('E004')).cookie });
    expect([refused.status, refused.body['code']]).toStrictEqual([503, 'maintenance']);

    expect((await put({ enabled: false })).status).toBe(200);
    expect((await join((await s.signIn('E004')).cookie)).socket.connected).toBe(true);
  });

  it('Scenario: A write that leaves maintenance OFF closes nobody', async () => {
    const aung = await join((await s.signIn('E004')).cookie);
    await publish({
      name: 'settings.changed',
      payload: { key: 'system.maintenance', branch_id: null },
    });
    await settle();
    expect(aung.socket.connected).toBe(true);
  });
});
