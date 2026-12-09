import { userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { type Client, connect, listening, settle, until } from './helpers/realtime.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-data-export task 3.6 - "The event export.ready carries ids, status and the generated file name" (API-RT-02):
// the event goes to `user:<requester>` and to no other room, with real sockets. Ko Aung (E004) is the requester;
// Ma Hnin (E002) is connected too and must hear nothing.
const { users } = FIXTURE_IDS;
const EXPORT_ID = '0199a3f2-7c1e-7b3a-9d4e-0000000000a1';
const FILE_NAME = 'point-bookings-2026-10-01_2026-10-05.csv';

let s: SeededApp;
let url: string;
let events: DomainEvents;
let background: BackgroundTasks;
let aung: Client;
let hnin: Client;
const open: Client[] = [];

const join = async (who: 'E002' | 'E004') => {
  const client = await connect(s, url, { cookie: (await s.signIn(who)).cookie });
  open.push(client);
  return client;
};

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T04:30:00Z'), { realtime: 'socket' });
  events = s.app.get(DomainEvents);
  background = s.app.get(BackgroundTasks);
  url = await listening(s);
  aung = await join('E004');
  hnin = await join('E002');
}, 60_000);
afterAll(async () => {
  for (const client of open) client.socket.close();
  await s.close();
});

describe('export.ready delivery', () => {
  it('reaches the requester and not the other connected user', async () => {
    events.deliver([
      {
        name: 'export.ready',
        payload: { export_id: EXPORT_ID, status: 'completed', file_name: FILE_NAME },
        rooms: [userRoom(users.E004)],
      },
    ]);
    await background.drain();
    await until(() => aung.seen.length === 1);
    await settle();
    expect(aung.seen[0]?.event).toBe('export.ready');
    expect(aung.seen[0]?.envelope).toMatchObject({
      event: 'export.ready',
      entity_type: 'exports',
      entity_id: EXPORT_ID,
      data: { export_id: EXPORT_ID, status: 'completed', file_name: FILE_NAME },
    });
    expect(hnin.seen).toStrictEqual([]);
  });

  it('a failed export carries its code only, to its own requester', async () => {
    const before = aung.seen.length;
    events.deliver([
      {
        name: 'export.ready',
        payload: {
          export_id: EXPORT_ID,
          status: 'failed',
          file_name: FILE_NAME,
          error_code: 'internal_error',
        },
        rooms: [userRoom(users.E002)],
      },
    ]);
    await background.drain();
    await until(() => hnin.seen.length === 1);
    await settle();
    expect(hnin.seen[0]?.envelope).toMatchObject({
      data: { status: 'failed', error_code: 'internal_error' },
    });
    expect(aung.seen).toHaveLength(before);
  });
});
