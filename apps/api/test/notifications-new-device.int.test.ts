import { randomUUID } from 'node:crypto';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DomainEvents } from '../src/common/events/domain-events.js';
import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { RateLimiter } from '../src/modules/platform/index.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { latestCode, requestCode, verify } from './helpers/sign-in.js';

// add-notifications-inbox task 5.3 — spec "Every new login session raises `login.new_device` once" ·
// D-AUTH-05 · NT-6 · D10: Ko Aung's e-mail-code sign-in writes one row for him with the device label; the same
// `auth.session_created` event delivered again (the shell hand-off, P1.AUTH.04 then P1.AUTH.06) adds none;
// a null `device_label` stays null in the payload.
const U = FIXTURE_IDS.users;
let t: SeededApp;

const rowsOf = (userId: string) =>
  t.prisma.notifications.findMany({
    where: { user_id: userId, notification_types: { code: 'login.new_device' } },
    orderBy: { id: 'asc' },
  });

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T09:01:00+06:30') });
}, 90_000);
afterAll(async () => {
  await t.close();
});

describe('add-notifications-inbox · login.new_device', () => {
  it("Ko Aung's sign-in writes one row for him, with the session id as occurrence", async () => {
    t.app.get(RateLimiter).reset();
    await requestCode(t, 'aung@point.test');
    const res = await verify(t, 'aung@point.test', (await latestCode(t, 'aung@point.test')) ?? '');
    expect(res.status).toBe(200);
    await t.app.get(BackgroundTasks).drain();
    const rows = await rowsOf(U.E004);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      template_key: 'notification.login.new_device',
      entity_type: 'user_sessions',
      link_path: null,
    });
    const session = await t.prisma.user_sessions.findFirstOrThrow({ where: { user_id: U.E004 } });
    expect(rows[0]?.entity_id).toBe(session.id);
    expect(rows[0]?.payload).toMatchObject({
      device_label: session.device_label,
      occurrence: `session:${session.id}`,
    });
    expect(await rowsOf(U.E002)).toHaveLength(0);
  });

  it('the same session event delivered twice adds no second row; a null device label stays null', async () => {
    const bus = t.app.get(DomainEvents);
    const session = await t.prisma.user_sessions.findFirstOrThrow({ where: { user_id: U.E004 } });
    const event = {
      name: 'auth.session_created',
      payload: {
        user_id: U.E004,
        session_id: session.id,
        login_method: 2,
        device_label: session.device_label,
        at: '2026-10-05T02:31:00.000Z',
      },
    };
    bus.deliver([event, event]);
    await t.app.get(BackgroundTasks).drain();
    expect(await rowsOf(U.E004)).toHaveLength(1);

    const other = randomUUID();
    bus.deliver([
      {
        name: 'auth.session_created',
        payload: { ...event.payload, session_id: other, device_label: null },
      },
    ]);
    await t.app.get(BackgroundTasks).drain();
    const rows = await rowsOf(U.E004);
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.entity_id === other)?.payload).toMatchObject({
      device_label: null,
    });
  });
});
