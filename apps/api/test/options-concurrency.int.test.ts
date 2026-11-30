import { ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resetHairColour, setOf } from './helpers/options.js';
import { ServiceOptions } from '../src/modules/catalog/index.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-option-services task 2.9 — two options writes on one service (design D4 step 1 · API-IDEM-06 ·
// CG-DB-08): the second waits on the service row and then sees the first's state. Monday 05/Oct/2026 10:00.
const { services } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let t: SeededApp;
let cookie = '';

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  cookie = (await t.signIn('E001')).cookie;
});
afterAll(() => t.close());
afterEach(() => resetHairColour(t.prisma));

const put = (body: object) =>
  t.http.put(`/api/v1/services/${services.HAIR_COLOUR}/options`).set('Cookie', cookie).send(body);
const addRed = async () => {
  const body = setOf(
    (await t.http.get(`/api/v1/services/${services.HAIR_COLOUR}/options`).set('Cookie', cookie))
      .body,
  );
  body.groups[0]?.values.push({ name_mm: 'အနီ', name_en: 'Red' } as never);
  return body;
};

describe('Two options writes at once (task 2.9 · API-IDEM-06)', () => {
  it('Scenario: A write waits on the locked service row until the first commits', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    // The first writer, held open: the service row is locked, the commit is still to come.
    const first = t.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM services WHERE id = ${services.HAIR_COLOUR}::uuid FOR UPDATE`;
      await gate;
    });
    await pause(300);
    let settled = false;
    const second = put(await addRed()).then((res) => {
      settled = true;
      return res;
    });
    await pause(700);
    expect(settled).toBe(false);
    release();
    await first;
    expect((await second).status).toBe(200);
  });

  it('Scenario: Two writers add Red — one 200, one 409 already_exists; the second saw the first', async () => {
    const body = await addRed();
    const results = await Promise.all([put(body), put(body)]);
    expect(results.map((res) => res.status).sort()).toStrictEqual([200, 409]);
    expect(results.find((res) => res.status === 409)?.body.code).toBe(ErrorCode.ALREADY_EXISTS);
    const reds = await t.prisma.service_option_values.count({
      where: {
        name_mm: 'အနီ',
        archived_at: null,
        service_option_groups: { service_id: services.HAIR_COLOUR },
      },
    });
    expect(reds).toBe(1);
    expect(
      await t.prisma.service_variants.count({
        where: { service_id: services.HAIR_COLOUR, archived_at: null },
      }),
    ).toBe(9);
  });
});
