import { ScopeType, branchRoom, sessionUpdated, userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { type DomainEvent, DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { MidnightRoomRefresher } from '../src/modules/platform/realtime/midnight-refresh.js';
import { RegisteredGrantSource } from '../src/modules/platform/settings/ports.js';
import { assignAt } from './helpers/branches.js';
import {
  type Client,
  connect,
  listening,
  namesOf,
  roomsOf,
  settle,
  until,
} from './helpers/realtime.js';
import { assignRole } from './helpers/roles.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-realtime-gateway tasks 3.5 – 3.9 — rooms at connect, `session.updated` recompute, delivery to
// `rooms`, the 00:00 recompute, with real sockets (API-RT-01 · API-RT-03 · P1-RULE-05 · D-ROLE-05 / 06 · RT-10).
const mmt = (local: string) => new Date(`${local}+06:30`);
const { B1, B2, B3 } = FIXTURE_IDS.branches;
const user = (who: FixturePerson) => FIXTURE_IDS.users[who];
const employee = (who: FixturePerson) => FIXTURE_IDS.employees[who];
const room = userRoom;
const sorted = (...rooms: string[]) => [...rooms].sort();

let s: SeededApp;
let url: string;
const open: Client[] = [];
const join = async (who: FixturePerson, extra: Parameters<typeof connect>[2] = {}) => {
  const { cookie } = await s.signIn(who);
  const client = await connect(s, url, { cookie, ...extra });
  open.push(client);
  return client;
};
const publish = async (...events: DomainEvent[]) => {
  await s.app.get(TransactionRunner).run(async () => {
    for (const event of events) s.app.get(DomainEvents).collect(event);
    await Promise.resolve();
  });
  await s.app.get(BackgroundTasks).drain();
};
const started = (branch: string, who: FixturePerson = 'E004') => ({
  name: 'visit.started',
  payload: {
    visit_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13',
    sale_id: '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14',
    branch_id: branch,
    performed_by_employee_id: employee(who),
    started_at: '2026-10-05T10:05:00+06:30',
    is_late_entry: false,
    proxy_reason: null,
    actor_user_id: user(who),
  },
  rooms: [branchRoom(branch), room(user(who))],
});

beforeAll(async () => {
  s = await seededApp(mmt('2026-10-05T10:00:00'), { realtime: 'socket' });
  url = await listening(s);
});
afterAll(async () => {
  for (const client of open) client.socket.close();
  await s.close();
});

describe('add-realtime-gateway · notifications · rooms are joined at connect from the read scope', () => {
  it('Scenario: A barber with no permission code — exactly his user room and B3', async () => {
    expect(await roomsOf(s, await join('E004'))).toStrictEqual(
      sorted(room(user('E004')), branchRoom(B3)),
    );
  });

  it('Scenario: A branch manager, a manager of another branch', async () => {
    expect(await roomsOf(s, await join('E002'))).toStrictEqual(
      sorted(room(user('E002')), branchRoom(B3)),
    );
    expect(await roomsOf(s, await join('E003'))).toStrictEqual(
      sorted(room(user('E003')), branchRoom(B1)),
    );
  });

  it('Scenario: The company admin — 5 rooms', async () => {
    expect(await roomsOf(s, await join('E001'))).toStrictEqual(
      sorted(room(user('E001')), branchRoom(B1), branchRoom(B2), branchRoom(B3), 'company'),
    );
  });

  it('Scenario: A grant covers a branch the person is not assigned to', async () => {
    await assignRole(s.prisma, {
      name: 'Sale viewer',
      employeeId: employee('E006'),
      codes: ['sale.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [B2],
    });
    expect(await roomsOf(s, await join('E006'))).toStrictEqual(
      sorted(room(user('E006')), branchRoom(B1), branchRoom(B2)),
    );
  });

  it('Scenario: An assignment that ended yesterday is not a room', async () => {
    await assignAt(s.prisma, {
      employeeId: employee('E005'),
      branchId: B2,
      from: '2026-10-01',
      to: '2026-10-04',
    });
    expect(await roomsOf(s, await join('E005'))).toStrictEqual(
      sorted(room(user('E005')), branchRoom(B3)),
    );
  });

  it('Scenario: A room asked for in the connect payload is ignored', async () => {
    const client = await join('E004', {
      auth: { client: 'point-app', rooms: ['company', branchRoom(B1)] },
    });
    expect(await roomsOf(s, client)).toStrictEqual(sorted(room(user('E004')), branchRoom(B3)));
  });
});

describe('add-realtime-gateway · notifications · an event is delivered to its top-level rooms, once per socket', () => {
  it('Scenario: A branch room and a user room — Ko Aung once, Ko Min and Ma Hnin; not B1', async () => {
    const [aung, min, hnin, htet, zaw] = [
      await join('E004'),
      await join('E005'),
      await join('E002'),
      await join('E006'),
      await join('E003'),
    ];
    await publish(started(B3));
    await until(() => [aung, min, hnin].every((c) => namesOf(c).includes('visit.started')));
    await settle();
    expect(
      [aung, min, hnin].map((c) => namesOf(c).filter((n) => n === 'visit.started').length),
    ).toStrictEqual([1, 1, 1]);
    expect([htet, zaw].map((c) => namesOf(c).length)).toStrictEqual([0, 0]);
  });

  it('Scenario: One event per recipient — neither envelope holds the other’s user id', async () => {
    const aung = await join('E004');
    const min = await join('E005');
    await publish(
      sessionUpdated(user('E004'), 'flag_changed'),
      sessionUpdated(user('E005'), 'flag_changed'),
    );
    await until(() => namesOf(aung).length === 1 && namesOf(min).length === 1);
    expect(JSON.stringify(aung.seen)).not.toContain(user('E005'));
    expect(JSON.stringify(min.seen)).not.toContain(user('E004'));
  });
});

describe('add-realtime-gateway · notifications · session.updated recomputes the rooms of the user’s sockets', () => {
  it('Scenario: A branch gained and lost — the socket is in the room before the event', async () => {
    const zaw = await join('E003');
    const { assignmentId } = await assignRole(s.prisma, {
      name: 'Manager B3',
      employeeId: employee('E003'),
      codes: ['sale.view'],
      scope: ScopeType.BRANCHES,
      branchIds: [B3],
    });
    const roomsAtEvent: string[][] = [];
    zaw.socket.on('session.updated', () => {
      void roomsOf(s, zaw).then((rooms) => roomsAtEvent.push(rooms));
    });
    await publish(sessionUpdated(user('E003'), 'role_changed'));
    await until(() => roomsAtEvent.length === 1);
    expect(roomsAtEvent[0]).toStrictEqual(
      sorted(room(user('E003')), branchRoom(B1), branchRoom(B3)),
    );
    await s.prisma.employee_roles.update({
      where: { id: assignmentId },
      data: { revoked_at: mmt('2026-10-05T10:00:00') },
    });
    await publish(sessionUpdated(user('E003'), 'role_changed'));
    await until(() => roomsAtEvent.length === 2);
    expect(roomsAtEvent[1]).toStrictEqual(sorted(room(user('E003')), branchRoom(B1)));
  });

  it('Scenario: The company room added and removed', async () => {
    const zaw = await join('E003');
    const { assignmentId } = await assignRole(s.prisma, {
      name: 'Company editor',
      employeeId: employee('E003'),
      codes: ['sale.view'],
      scope: ScopeType.COMPANY,
    });
    await publish(sessionUpdated(user('E003'), 'scope_changed'));
    await until(() => namesOf(zaw).length === 1);
    expect(await roomsOf(s, zaw)).toStrictEqual(
      sorted(room(user('E003')), branchRoom(B1), branchRoom(B2), branchRoom(B3), 'company'),
    );
    await s.prisma.employee_roles.update({
      where: { id: assignmentId },
      data: { revoked_at: mmt('2026-10-05T10:00:00') },
    });
    await publish(sessionUpdated(user('E003'), 'scope_changed'));
    await until(() => namesOf(zaw).length === 2);
    expect(await roomsOf(s, zaw)).toStrictEqual(sorted(room(user('E003')), branchRoom(B1)));
  });

  it('Scenario: The other sessions of the user are recomputed too; Ko Min receives nothing', async () => {
    const phone = await join('E004');
    const laptop = await join('E004');
    const min = await join('E005');
    await publish(sessionUpdated(user('E004'), 'role_changed'));
    await until(() => namesOf(phone).length === 1 && namesOf(laptop).length === 1);
    await settle();
    expect(namesOf(min)).toStrictEqual([]);
  });

  it('Scenario: The recompute fails — his sockets are disconnected, none gets the event, one error line, no grants', async () => {
    const aung = await join('E004');
    const laptop = await join('E004');
    const rows = vi
      .spyOn(s.app.get(RegisteredGrantSource), 'rowsFor')
      .mockRejectedValue(new Error('database down'));
    s.logs.length = 0;
    await publish(sessionUpdated(user('E004'), 'role_changed'));
    await until(() => aung.reason !== undefined && laptop.reason !== undefined);
    rows.mockRestore();
    expect([namesOf(aung), namesOf(laptop)]).toStrictEqual([[], []]);
    const errors = s.logs.filter((line) => line['level'] === 50);
    expect(errors).toHaveLength(1);
    expect(JSON.stringify(errors)).not.toContain('sale.view');
  });
});

describe('add-realtime-gateway · notifications · rooms are computed again at 00:00 Myanmar time', () => {
  it('Scenario: An assignment that ended yesterday leaves at midnight; one that starts today joins; no message is sent', async () => {
    s.clock?.set(mmt('2026-10-05T18:00:00'));
    await assignAt(s.prisma, {
      employeeId: employee('E007'),
      branchId: B1,
      from: '2026-10-01',
      to: '2026-10-05',
    });
    await assignAt(s.prisma, { employeeId: employee('E004'), branchId: B2, from: '2026-10-06' });
    const thura = await join('E007');
    const aung = await join('E004');
    expect(await roomsOf(s, thura)).toStrictEqual(
      sorted(room(user('E007')), branchRoom(B1), branchRoom(B2)),
    );
    expect(await roomsOf(s, aung)).toStrictEqual(sorted(room(user('E004')), branchRoom(B3)));

    s.clock?.set(mmt('2026-10-06T00:00:00'));
    await s.app.get(MidnightRoomRefresher).run();
    expect(await roomsOf(s, thura)).toStrictEqual(sorted(room(user('E007')), branchRoom(B2)));
    expect(await roomsOf(s, aung)).toStrictEqual(
      sorted(room(user('E004')), branchRoom(B2), branchRoom(B3)),
    );
    expect([namesOf(thura), namesOf(aung)]).toStrictEqual([[], []]);
    expect(s.logs.some((line) => line['msg'] === 'rt.midnight_refresh')).toBe(true);

    s.clock?.set(mmt('2026-10-06T00:00:01'));
    await publish(
      { ...started(B1, 'E006'), rooms: [branchRoom(B1)] },
      { ...started(B2, 'E007'), rooms: [branchRoom(B2)] },
    );
    await until(() => namesOf(aung).length === 1);
    expect(namesOf(thura)).toStrictEqual(['visit.started']);
  });
});
