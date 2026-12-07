import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-attendance-records task 1.3 — attendance spec "The automatic clock-out is a company setting, off by
// default" (Part 5 §17 · P5-RULE-14 · D-ATT-04 ★ · AR1 ★) through PUT /v1/settings/{key} of add-settings-store:
// the default 0 from the default, 30 stored, −1 refused, a branch override refused, not client-readable.
// U Kyaw Zin on Monday 05/Oct/2026 at 9:00 AM.
const { branches } = FIXTURE_IDS;
const KEY = 'attendance.auto_clock_out_after_shift_minutes';

let s: SeededApp;
let cookie = '';

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T09:00:00+06:30'));
  cookie = (await s.signIn('E001')).cookie;
});
afterAll(() => s.close());

const put = (body: object) =>
  s.http.put(`/api/v1/settings/${KEY}`).set('Cookie', cookie).send(body);
const effective = async () => {
  const res = await s.http.get('/api/v1/settings?module=attendance').set('Cookie', cookie);
  const item = (
    res.body as { items: { key: string; effective: unknown; source: string }[] }
  ).items.find((entry) => entry.key === KEY);
  return [item?.effective, item?.source];
};

describe('add-attendance-records · attendance · The automatic clock-out is a company setting, off by default', () => {
  it('Scenario: Default and a value — 0 from the default, then 30', async () => {
    expect(await effective()).toStrictEqual([0, 'default']);
    const res = await put({ value: 30 });
    expect(res.status).toBe(200);
    expect(await effective()).toStrictEqual([30, 'company']);
  });

  it('Scenario: −1 is refused with too_small, the stored value stays', async () => {
    const res = await put({ value: -1 });
    expect(res.status).toBe(400);
    expect(res.body.errors[0]).toMatchObject({ field: 'value', code: 'too_small' });
    expect((await effective())[0]).toBe(30);
  });

  it('Scenario: A branch override is refused with setting_scope', async () => {
    const res = await put({ value: 15, branch_id: branches.B3 });
    expect([res.status, res.body.code]).toStrictEqual([400, 'setting_scope']);
  });

  it('is not client-readable', async () => {
    const res = await s.http.get('/api/v1/settings?module=attendance').set('Cookie', cookie);
    const item = (
      res.body as { items: { key: string; definition: { client_readable: boolean } }[] }
    ).items.find((entry) => entry.key === KEY);
    expect(item?.definition.client_readable).toBe(false);
  });
});

describe('add-attendance-records · attendance · The job queue (task 1.1 · ADR-002)', () => {
  it('Scenario: attendance.detect_exceptions exists with the ADR-002 policy — 3 retries, backoff, 30 days kept', async () => {
    const queues = await s.prisma.$queryRaw<
      { retry_limit: number; retry_backoff: boolean; deletion_seconds: number }[]
    >`SELECT retry_limit, retry_backoff, deletion_seconds FROM pgboss.queue WHERE name = 'attendance.detect_exceptions'`;
    expect(queues).toStrictEqual([
      { retry_limit: 3, retry_backoff: true, deletion_seconds: 30 * 86_400 },
    ]);
  });
});
