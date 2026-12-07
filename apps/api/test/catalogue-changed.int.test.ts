import { branchRoom } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { DomainEvents, type DomainEvent } from '../src/common/events/domain-events.js';
import { type CatalogueBuilder, catalogueBuilder } from './helpers/catalogue.js';
import {
  type CatalogueSnapshot,
  restoreCatalogue,
  snapshotCatalogue,
} from './helpers/catalogue-reset.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-service-catalogue task 6.4 — `catalogue.changed` of Part 2 §13 (API-RT-01 · API-RT-02 · API-RT-03 · design
// D13): the category and service writes P2.CAT.02 – 04 and P2.SVC.02, 04, 05 announce `{ entity, id }` to the
// room of every branch; the branch sale write P2.SVC.06 announces `{ entity: 'service', id, branch_id }` to that
// branch's room, one event per branch it changed. A refused, rolled-back or unchanged write announces nothing.
// Monday 05/Oct/2026 at 10:00 AM MMT on the fixture catalogue: Haircut sold at B1 – B3, Hair wash too.
const { serviceCategories, branches, services } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const API = '/api/v1';
const ADMIN = 'E001';

let t: SeededApp;
let build: CatalogueBuilder;
let snapshot: CatalogueSnapshot;
let cookie = '';
let everyBranch: string[] = [];
const events: DomainEvent[] = [];

beforeAll(async () => {
  t = await startSeededApp({ now: new Date(NOW) });
  build = await catalogueBuilder(t.prisma);
  snapshot = await snapshotCatalogue(t.prisma);
  cookie = (await t.signIn(ADMIN)).cookie;
  everyBranch = (await t.prisma.branches.findMany({ orderBy: { code: 'asc' } })).map(
    (row) => row.id,
  );
  t.app.get(DomainEvents).on('catalogue.changed', (event) => {
    events.push(event);
  });
});
afterAll(() => t.close());
beforeEach(() => {
  events.length = 0;
});
afterEach(async () => {
  t.clock?.set(new Date(NOW));
  await restoreCatalogue(t.prisma, snapshot);
  await build.cleanup();
  // hard-delete: CG-TEST-09 — removes the categories this test made
  await t.prisma.service_categories.deleteMany({
    where: { id: { not: serviceCategories.SERVICES } },
  });
});

const send = (method: 'post' | 'patch' | 'put', path: string, body: object = {}) =>
  t.http[method](`${API}${path}`).set('Cookie', cookie).send(body);
const detail = async (id: string) =>
  (await t.http.get(`${API}/services/${id}`).set('Cookie', cookie)).body;
const everyRoom = () => everyBranch.map(branchRoom);
const KIDS = { name_mm: 'ကလေး', name_en: 'Kids' };

describe('Category writes announce one event to every branch room (task 6.4 · P2.CAT.02 – 04)', () => {
  it('Scenario: create, rename and archive a category — one event each, no branch_id', async () => {
    const created = await send('post', '/service-categories', KIDS);
    expect(created.status).toBe(201);
    const id: string = created.body.id;
    expect(events).toStrictEqual([
      { name: 'catalogue.changed', payload: { entity: 'category', id }, rooms: everyRoom() },
    ]);

    events.length = 0;
    const renamed = await send('patch', `/service-categories/${id}`, {
      name_en: 'Children',
      expected_updated_at: created.body.updated_at,
    });
    expect(renamed.status).toBe(200);
    expect(events).toStrictEqual([
      { name: 'catalogue.changed', payload: { entity: 'category', id }, rooms: everyRoom() },
    ]);

    events.length = 0;
    expect((await send('post', `/service-categories/${id}/archive`)).status).toBe(200);
    expect(events).toStrictEqual([
      { name: 'catalogue.changed', payload: { entity: 'category', id }, rooms: everyRoom() },
    ]);
  });

  it('the same rename again, a stale token, a taken name and a repeated archive announce nothing', async () => {
    const created = await send('post', '/service-categories', KIDS);
    const id: string = created.body.id;
    const renamed = await send('patch', `/service-categories/${id}`, {
      name_en: 'Children',
      expected_updated_at: created.body.updated_at,
    });
    events.length = 0;
    const again = await send('patch', `/service-categories/${id}`, {
      name_en: 'Children',
      expected_updated_at: renamed.body.updated_at,
    });
    expect(again.status).toBe(200);
    const stale = await send('patch', `/service-categories/${id}`, {
      name_en: 'Other',
      expected_updated_at: '2026-10-05T09:00:00.000+06:30',
    });
    expect(stale.status).toBe(409);
    const taken = await send('post', '/service-categories', KIDS);
    expect(taken.status).toBe(409);
    await send('post', `/service-categories/${id}/archive`);
    events.length = 0;
    expect((await send('post', `/service-categories/${id}/archive`)).status).toBe(200);
    expect(events).toStrictEqual([]);
  });
});

describe('Service writes announce one event to every branch room (task 6.4 · P2.SVC.02, 04, 05)', () => {
  it('Scenario: U Kyaw Zin renames Haircut — one event to B1, B2 and B3, entity service', async () => {
    const row = await detail(services.HAIRCUT);
    const res = await send('patch', `/services/${services.HAIRCUT}`, {
      name_en: 'Haircut!',
      expected_updated_at: row.updated_at,
    });
    expect(res.status).toBe(200);
    expect(events).toStrictEqual([
      {
        name: 'catalogue.changed',
        payload: { entity: 'service', id: services.HAIRCUT },
        rooms: everyRoom(),
      },
    ]);
  });

  it('Scenario: the same rename again announces nothing, nor does a stale token or a taken name', async () => {
    const row = await detail(services.HAIRCUT);
    const body = { name_en: 'Haircut!', expected_updated_at: row.updated_at };
    await send('patch', `/services/${services.HAIRCUT}`, body);
    const after = await detail(services.HAIRCUT);
    events.length = 0;
    const same = await send('patch', `/services/${services.HAIRCUT}`, {
      name_en: 'Haircut!',
      expected_updated_at: after.updated_at,
    });
    expect(same.status).toBe(200);
    expect((await send('patch', `/services/${services.HAIRCUT}`, body)).status).toBe(409);
    const taken = await send('patch', `/services/${services.SHAVE}`, {
      name_mm: row.name_mm,
      expected_updated_at: (await detail(services.SHAVE)).updated_at,
    });
    expect(taken.status).toBe(409);
    expect(events).toStrictEqual([]);
  });

  it('Scenario: create and archive a service — one event each', async () => {
    const category = await build.category({ ...KIDS, sort_order: 2 });
    const created = await send('post', '/services', {
      category_id: category,
      name_mm: 'ကလေးဆံပင်ညှပ်',
      name_en: 'Kids haircut',
      pricing_mode: 1,
    });
    expect(created.status).toBe(201);
    const id: string = created.body.id;
    expect(events).toStrictEqual([
      {
        name: 'catalogue.changed',
        payload: { entity: 'service', id },
        rooms: everyRoom(),
      },
    ]);
    events.length = 0;
    expect((await send('post', `/services/${id}/archive`)).status).toBe(200);
    expect(events).toStrictEqual([
      { name: 'catalogue.changed', payload: { entity: 'service', id }, rooms: everyRoom() },
    ]);
    events.length = 0;
    expect((await send('post', `/services/${id}/archive`)).status).toBe(200);
    expect(events).toStrictEqual([]);
  });

  it('a refused create announces nothing', async () => {
    const taken = await send('post', '/services', {
      category_id: serviceCategories.SERVICES,
      name_mm: (await detail(services.HAIRCUT)).name_mm,
      pricing_mode: 1,
    });
    expect(taken.status).toBe(409);
    expect(events).toStrictEqual([]);
  });
});

describe('The branch sale write announces one event per changed branch (task 6.4 · P2.SVC.06)', () => {
  const sale = (items: object[]) =>
    send('put', `/services/${services.HAIR_WASH}/branches`, { items });

  it('Scenario: U Kyaw Zin stops selling Hair wash at B3 — one event to branch B3 with branch_id', async () => {
    expect(
      (await sale([{ branch_id: branches.B3, sold: false, duration_minutes: 10 }])).status,
    ).toBe(200);
    expect(events).toStrictEqual([
      {
        name: 'catalogue.changed',
        payload: { entity: 'service', id: services.HAIR_WASH, branch_id: branches.B3 },
        rooms: [branchRoom(branches.B3)],
      },
    ]);
  });

  it('two changed branches give two events, an unchanged item none, and a repeat none', async () => {
    const items = [
      { branch_id: branches.B1, sold: false, duration_minutes: 10 },
      { branch_id: branches.B2, sold: true, duration_minutes: 10 },
      { branch_id: branches.B3, sold: false, duration_minutes: 10 },
    ];
    const first = await sale(items);
    expect(first.status).toBe(200);
    expect(events.map((event) => [event.payload, event.rooms])).toStrictEqual([
      [
        { entity: 'service', id: services.HAIR_WASH, branch_id: branches.B1 },
        [branchRoom(branches.B1)],
      ],
      [
        { entity: 'service', id: services.HAIR_WASH, branch_id: branches.B3 },
        [branchRoom(branches.B3)],
      ],
    ]);
    events.length = 0;
    expect((await sale(items)).status).toBe(200);
    expect(events).toStrictEqual([]);
  });

  it('a refused branch write (unknown branch) announces nothing', async () => {
    const res = await sale([
      { branch_id: branches.B3, sold: false, duration_minutes: 10 },
      { branch_id: '0199a3f2-0000-7000-8001-0000000000ff', sold: true, duration_minutes: 10 },
    ]);
    expect(res.status).toBe(403);
    expect(events).toStrictEqual([]);
  });
});
