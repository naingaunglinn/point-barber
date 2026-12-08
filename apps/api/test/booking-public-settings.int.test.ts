import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-public-booking-modal task 1.2 — booking spec "Three booking settings exist with their defaults and ranges"
// (D-PLT-16 · Part 3 §10 · owner PB2 ★ · PB7 ★ · PB-E = A) through PUT /v1/settings/{key} of add-settings-store.
// U Kyaw Zin on Monday 05/Oct/2026 at 10:00 AM. The cutoff scenario that reads BK-HLA at 2:59 PM
// (`can_change` = true) is task 7.x, with the booking read it needs.
const MAX_SERVICES = 'booking.public_max_services';
const PER_HOUR = 'booking.public_rate_limit_per_hour';
const CUTOFF = 'booking.customer_change_cutoff_minutes';

let s: SeededApp;
let cookie = '';

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:00:00+06:30'));
  cookie = (await s.signIn('E001')).cookie;
});
afterAll(() => s.close());

const put = (key: string, body: object) =>
  s.http.put(`/api/v1/settings/${key}`).set('Cookie', cookie).send(body);
const effective = async (key: string) => {
  const res = await s.http.get('/api/v1/settings?module=booking').set('Cookie', cookie);
  const item = (
    res.body as { items: { key: string; effective: unknown; source: string }[] }
  ).items.find((entry) => entry.key === key);
  return [item?.effective, item?.source];
};

describe('add-public-booking-modal · booking · Three booking settings exist with their defaults and ranges', () => {
  it('Scenario: The defaults — 5, 10 and 120, all from the default', async () => {
    expect(await effective(MAX_SERVICES)).toStrictEqual([5, 'default']);
    expect(await effective(PER_HOUR)).toStrictEqual([10, 'default']);
    expect(await effective(CUTOFF)).toStrictEqual([120, 'default']);
  });

  it('Scenario: Out of range — 0, −1 and 101 are refused with 400 validation and the values stay', async () => {
    for (const [key, value] of [
      [PER_HOUR, 0],
      [CUTOFF, -1],
      [MAX_SERVICES, 101],
      [MAX_SERVICES, 0],
    ] as const) {
      const res = await put(key, { value });
      expect([res.status, res.body.code]).toStrictEqual([400, 'validation']);
    }
    expect(await effective(MAX_SERVICES)).toStrictEqual([5, 'default']);
    expect(await effective(PER_HOUR)).toStrictEqual([10, 'default']);
    expect(await effective(CUTOFF)).toStrictEqual([120, 'default']);
  });

  it('Scenario: The upper end — public_max_services = 100 is stored', async () => {
    expect((await put(MAX_SERVICES, { value: 100 })).status).toBe(200);
    expect(await effective(MAX_SERVICES)).toStrictEqual([100, 'company']);
  });

  it('Scenario: Zero cutoff — the value is stored', async () => {
    expect((await put(CUTOFF, { value: 0 })).status).toBe(200);
    expect(await effective(CUTOFF)).toStrictEqual([0, 'company']);
  });

  it('Scenario: Company scope only — a branch override is refused, and a client cannot read them', async () => {
    const branch = await put(PER_HOUR, { value: 3, branch_id: FIXTURE_IDS.branches.B3 });
    expect([branch.status, branch.body.code]).toStrictEqual([400, 'setting_scope']);
    const client = await s.http.get('/api/v1/settings/client');
    expect(JSON.stringify(client.body)).not.toContain('public_max_services');
  });
});
