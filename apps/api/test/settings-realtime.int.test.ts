import { COMPANY_ROOM, firstMoneyMember, userRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BackgroundTasks } from '../src/common/http/background-tasks.js';
import { InMemoryRealtimePublisher, RealtimePublisher } from '../src/modules/platform/index.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-settings-store tasks 3.13 and 3.14 (pull request C · Part 1 §11 · P1-RULE-06 · P1-RULE-08 · API-RT-02 / 03 ·
// design D6): a changed setting is announced to the `company` room with the key and the branch only (no value, so
// no secret and no amount), and a change of the company value `dashboard.show_own_earnings_all` tells every user
// whose own flag is unset with one `session.updated` `settings_changed`. Monday 05/Oct/2026 at 9:00 AM MMT.
const { users, employees, branches } = FIXTURE_IDS;
const API = '/api/v1/settings';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T09:00:00+06:30'), { poolSize: 6 });
  // Ko Min's own flag is set (false); Ko Aung's is unset (null) — the effective flag follows the switch for him.
  await s.prisma.employees.update({
    where: { id: employees.E005 },
    data: { show_own_earnings: false },
  });
  await s.prisma.employees.update({
    where: { id: employees.E004 },
    data: { show_own_earnings: null },
  });
});
afterAll(() => s.close());

const publisher = () => {
  const bound = s.app.get(RealtimePublisher);
  if (!(bound instanceof InMemoryRealtimePublisher)) throw new Error('expected the in-memory fake');
  return bound;
};
const cookieOf = async (who: FixturePerson) => {
  const cookie = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, cookie);
  return cookie;
};
const put = async (who: FixturePerson, key: string, body: object) => {
  const res = await s.http
    .put(`${API}/${key}`)
    .set('Cookie', await cookieOf(who))
    .send(body);
  await s.app.get(BackgroundTasks).drain();
  return res;
};
const sent = (name: string) =>
  publisher().messages.filter((message) => message.envelope.event === name);

describe('settings.changed reaches the company room (task 3.13 · Part 1 §11)', () => {
  it("Scenario: U Kyaw Zin's company write — one event to company, branch_id null, the key only", async () => {
    publisher().clear();
    const res = await put('E001', 'booking.slot_interval_minutes', { value: 15 });
    expect(res.status).toBe(200);
    const [message, ...rest] = sent('settings.changed');
    expect(rest).toStrictEqual([]);
    expect(message?.rooms).toStrictEqual([COMPANY_ROOM]);
    expect(message?.envelope).toMatchObject({
      event: 'settings.changed',
      branch_id: null,
      entity_type: null,
      entity_id: null,
      data: { key: 'booking.slot_interval_minutes' },
    });
    expect(Object.keys(message?.envelope.data ?? {})).toStrictEqual(['key']);
    expect(firstMoneyMember(message?.envelope.data ?? {})).toBeUndefined();
  });

  it("Scenario: Ma Hnin's B3 transport-fee override — one event to company with branch_id B3", async () => {
    await put('E001', 'home_service.transport_fee_amount', { value: 2000 });
    publisher().clear();
    const res = await put('E002', 'home_service.transport_fee_amount', {
      value: 3000,
      branch_id: branches.B3,
    });
    expect(res.status).toBe(200);
    const [message, ...rest] = sent('settings.changed');
    expect(rest).toStrictEqual([]);
    expect(message?.rooms).toStrictEqual([COMPANY_ROOM]);
    expect(message?.envelope).toMatchObject({
      branch_id: branches.B3,
      data: { key: 'home_service.transport_fee_amount' },
    });
  });

  it('the same value again and two refused writes announce nothing', async () => {
    publisher().clear();
    expect((await put('E001', 'booking.slot_interval_minutes', { value: 15 })).status).toBe(200);
    expect((await put('E001', 'booking.slot_interval_minutes', { value: 20 })).status).toBe(400);
    expect((await put('E002', 'booking.slot_interval_minutes', { value: 30 })).status).toBe(403);
    expect(sent('settings.changed')).toStrictEqual([]);
  });
});

describe('a change of the company earnings switch tells the users it governs (task 3.14 · P1-RULE-06)', () => {
  const heard = () =>
    sent('session.updated').map((message) => ({
      rooms: message.rooms,
      data: message.envelope.data,
    }));

  it('Scenario: U Kyaw Zin sets it to true — Ko Aung (unset) gets one session.updated, Ko Min (false) none', async () => {
    publisher().clear();
    const res = await put('E001', 'dashboard.show_own_earnings_all', { value: true });
    expect(res.status).toBe(200);
    const events = heard();
    const rooms = events.map((event) => event.rooms.join());
    expect(rooms).toContain(userRoom(users.E004));
    expect(rooms).not.toContain(userRoom(users.E005));
    expect(new Set(rooms).size).toBe(rooms.length);
    expect(events.every((event) => event.data['reason'] === 'settings_changed')).toBe(true);
    expect(events.every((event) => Object.keys(event.data).join() === 'reason')).toBe(true);
  });

  it('the same value again, and another key, tell no one', async () => {
    publisher().clear();
    expect((await put('E001', 'dashboard.show_own_earnings_all', { value: true })).status).toBe(
      200,
    );
    expect((await put('E001', 'booking.slot_interval_minutes', { value: 30 })).status).toBe(200);
    expect(heard()).toStrictEqual([]);
  });

  it('turning it off again tells the same users', async () => {
    publisher().clear();
    await put('E001', 'dashboard.show_own_earnings_all', { value: false });
    expect(heard().map((event) => event.rooms.join())).toContain(userRoom(users.E004));
  });
});
