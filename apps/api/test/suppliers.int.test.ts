import { randomUUID } from 'node:crypto';

import { type Mmk, supplierSchema } from '@point/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { draftPurchase } from './builders/inventory.js';
import { PRODUCT, SUPPLIER, auditTracker, resetSuppliers } from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { FIXTURE_IDS } from '@point/shared/testing';

// add-product-catalogue task 5.2 — inventory "Create and edit a supplier", "The suppliers list and one
// supplier", "Archive a supplier", "Names are unique among non-archived rows" and "Writes on an archived row
// answer not found" for P6.SUP.01 / 03 – 07 (PC7 ★ · design D4 / D5 / D8 / D9). The fixture supplier Shwe Hla
// Trading; Monday 05/Oct/2026, 10:00 AM MMT.
type Caller = { readonly cookie: string };
let t: SeededApp;
let kyawZin: Caller;
let trail: ReturnType<typeof auditTracker>;

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  kyawZin = await t.signIn('E001');
  trail = auditTracker(t.prisma, 'suppliers');
});
beforeEach(async () => {
  await trail.mark();
  await resetSuppliers(t.prisma);
  t.clock?.set(new Date('2026-10-05T10:00:00+06:30'));
});
afterAll(async () => {
  await t.close();
});

const create = (body: unknown) =>
  t.http
    .post('/api/v1/suppliers')
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const patch = (id: string, body: unknown) =>
  t.http
    .patch(`/api/v1/suppliers/${id}`)
    .set('Cookie', kyawZin.cookie)
    .send(body as object);
const post = (path: string) =>
  t.http.post(`/api/v1/suppliers/${path}`).set('Cookie', kyawZin.cookie);
const list = (query = '') => t.http.get(`/api/v1/suppliers${query}`).set('Cookie', kyawZin.cookie);
const row = (id: string) => t.prisma.suppliers.findUniqueOrThrow({ where: { id } });
const current = async (id: string) => (await row(id)).updated_at.toISOString();
const names = (body: { items: { name: string }[] }) => body.items.map((s) => s.name);
const SHWE = SUPPLIER.SHWE_HLA;

describe('add-product-catalogue · inventory · Create and edit a supplier', () => {
  it('Scenario: Golden Comb Supplies — 201 with the phone as typed, status 1, a Location, one audit row', async () => {
    const res = await create({ name: 'Golden Comb Supplies', phone: '09 450 000 333 (Ko Lin)' });
    expect(res.status).toBe(201);
    const supplier = supplierSchema.parse(res.body);
    expect(supplier).toMatchObject({
      name: 'Golden Comb Supplies',
      phone: '09 450 000 333 (Ko Lin)',
      address: null,
      notes: null,
      status: 1,
      archived_at: null,
    });
    expect(res.headers.location).toBe(`/api/v1/suppliers/${supplier.id}`);
    expect(await trail.rows()).toMatchObject([
      { action: 'supplier.create', branch_id: null, before_data: null },
    ]);
  });

  it('Scenario: name 200 characters is 201; 201 characters is 400 too_big on name', async () => {
    expect((await create({ name: 'S'.repeat(200) })).status).toBe(201);
    const long = await create({ name: 'S'.repeat(201) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({
      code: 'validation',
      errors: [{ field: 'name', code: 'too_big', params: { maximum: 200 } }],
    });
    expect((await create({ name: '   ' })).status).toBe(400);
    expect(await t.prisma.suppliers.count()).toBe(2);
  });

  it.each([
    ['notes', 2000],
    ['address', 1000],
    ['phone', 50],
  ])(
    'Scenario: %s at %i characters is 200, one over is 400 too_big on the member',
    async (member, max) => {
      const first = await patch(SHWE, {
        [member]: 'x'.repeat(max),
        expected_updated_at: await current(SHWE),
      });
      expect(first.status).toBe(200);
      expect(first.body[member]).toHaveLength(max);
      const over = await patch(SHWE, {
        [member]: 'x'.repeat(max + 1),
        expected_updated_at: await current(SHWE),
      });
      expect(over.status).toBe(400);
      expect(over.body).toMatchObject({ errors: [{ field: member, code: 'too_big' }] });
    },
  );

  it('Scenario: the name with a trailing space is taken — 409 already_exists, nothing stored', async () => {
    const res = await create({ name: 'Shwe Hla Trading ' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists' });
    expect(await t.prisma.suppliers.count()).toBe(1);
    expect(await trail.rows()).toStrictEqual([]);
  });

  it('a blank phone, address and notes are stored as null', async () => {
    const res = await create({ name: 'Blank Ltd', phone: '  ', address: '', notes: ' ' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ phone: null, address: null, notes: null });
  });

  it('two connections creating the same name at once — one 201 and one 409 (the index decides)', async () => {
    const [a, b] = await Promise.all([
      create({ name: 'Race Supplies' }),
      create({ name: 'Race Supplies' }),
    ]);
    expect([a.status, b.status].sort()).toStrictEqual([201, 409]);
    expect(await t.prisma.suppliers.count({ where: { name: 'Race Supplies' } })).toBe(1);
  });

  it('Scenario: switch a supplier off — 200 with status 0, an update audit row with the status', async () => {
    const res = await patch(SHWE, { status: 0, expected_updated_at: await current(SHWE) });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 0 });
    expect(await trail.rows()).toMatchObject([
      { action: 'supplier.update', after_data: { status: 0 }, before_data: { status: 1 } },
    ]);
  });

  it('a stale expected_updated_at is 409 conflict, a missing one 400, an unchanged body writes nothing', async () => {
    const stamp = await current(SHWE);
    expect((await patch(SHWE, { phone: '09 1', expected_updated_at: stamp })).status).toBe(200);
    const stale = await patch(SHWE, { phone: '09 2', expected_updated_at: stamp });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'conflict' });
    const missing = await patch(SHWE, { phone: '09 3' });
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ errors: [{ field: 'expected_updated_at' }] });
    const same = await patch(SHWE, { phone: '09 1', expected_updated_at: await current(SHWE) });
    expect(same.status).toBe(200);
    expect((await trail.rows()).map((r) => r.action)).toStrictEqual(['supplier.update']);
  });

  it('a rename to the name another supplier holds is 409 already_exists; clearing the phone stores null', async () => {
    const other = supplierSchema.parse((await create({ name: 'Golden Comb Supplies' })).body);
    const taken = await patch(other.id, {
      name: 'Shwe Hla Trading',
      expected_updated_at: other.updated_at,
    });
    expect(taken.status).toBe(409);
    expect(taken.body).toMatchObject({ code: 'already_exists' });
    const cleared = await patch(SHWE, { phone: null, expected_updated_at: await current(SHWE) });
    expect(cleared.status).toBe(200);
    expect(cleared.body).toMatchObject({ phone: null });
  });
});

describe('add-product-catalogue · inventory · The suppliers list and one supplier', () => {
  const seed = async () => {
    await create({ name: 'Golden Comb Supplies', phone: '09 450 000 333' });
    await create({ name: 'Alpha Barber Tools', phone: '09 111 222 333' });
    await create({ name: 'a_b%c', phone: null });
  };

  it('Scenario: ordered by name, ACTIVE only, with total — and paged by next_cursor', async () => {
    await seed();
    const res = await list();
    expect(res.status).toBe(200);
    expect(names(res.body)).toStrictEqual([
      'a_b%c',
      'Alpha Barber Tools',
      'Golden Comb Supplies',
      'Shwe Hla Trading',
    ]);
    expect(res.body).toMatchObject({ total: 4, next_cursor: null });
    const first = await list('?limit=3');
    expect(names(first.body)).toHaveLength(3);
    expect(first.body.next_cursor).toEqual(expect.any(String));
    const second = await list(`?limit=3&cursor=${first.body.next_cursor}`);
    expect(names(second.body)).toStrictEqual(['Shwe Hla Trading']);
    expect(second.body.next_cursor).toBeNull();
    expect(second.body.total).toBe(4);
    expect([...names(first.body), ...names(second.body)].sort()).toStrictEqual(
      names(res.body).sort(),
    );
  });

  it('Scenario: search by phone — q=450 000 222 finds only Shwe Hla Trading; q matches name, ignores case, escapes wildcards', async () => {
    await seed();
    expect(names((await list('?q=450 000 222')).body)).toStrictEqual(['Shwe Hla Trading']);
    expect(names((await list('?q=ALPHA')).body)).toStrictEqual(['Alpha Barber Tools']);
    expect(names((await list('?q=%25')).body)).toStrictEqual(['a_b%c']);
    expect(names((await list('?q=_')).body)).toStrictEqual(['a_b%c']);
    expect(names((await list('?q=%20%20')).body)).toHaveLength(4);
  });

  it('status and include_archived — the archived and the switched-off rows follow the filters', async () => {
    await seed();
    const golden = (
      await t.prisma.suppliers.findFirstOrThrow({
        where: { name: 'Golden Comb Supplies' },
      })
    ).id;
    await patch(golden, { status: 0, expected_updated_at: await current(golden) });
    await post(`${SHWE}/archive`);
    expect(names((await list()).body)).toStrictEqual(['a_b%c', 'Alpha Barber Tools']);
    expect(names((await list('?status=0')).body)).toStrictEqual(['Golden Comb Supplies']);
    expect(names((await list('?status=0&status=1')).body)).toStrictEqual([
      'a_b%c',
      'Alpha Barber Tools',
      'Golden Comb Supplies',
    ]);
    const all = await list('?include_archived=true&status=0&status=1');
    expect(names(all.body)).toContain('Shwe Hla Trading');
    expect(
      all.body.items.find((s: { name: string }) => s.name === 'Shwe Hla Trading'),
    ).toMatchObject({
      archived_at: expect.any(String),
    });
  });

  it('limit 1 and 100 answer 200; 101 and 0 answer 400 validation on limit; a bad cursor is 400', async () => {
    expect((await list('?limit=1')).status).toBe(200);
    expect((await list('?limit=100')).status).toBe(200);
    for (const limit of [101, 0]) {
      const res = await list(`?limit=${limit}`);
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', errors: [{ field: 'limit' }] });
    }
    expect((await list('?cursor=zzz')).status).toBe(400);
  });

  it('Scenario: the detail of an archived supplier is 200 with archived_at; an unknown id is 404', async () => {
    await post(`${SHWE}/archive`);
    const res = await t.http.get(`/api/v1/suppliers/${SHWE}`).set('Cookie', kyawZin.cookie);
    expect(res.status).toBe(200);
    expect(supplierSchema.parse(res.body)).toMatchObject({
      name: 'Shwe Hla Trading',
      archived_at: expect.any(String),
    });
    const unknown = await t.http
      .get(`/api/v1/suppliers/${randomUUID()}`)
      .set('Cookie', kyawZin.cookie);
    expect(unknown.status).toBe(404);
    expect(unknown.body).toMatchObject({ code: 'not_found' });
  });
});

describe('add-product-catalogue · inventory · Archive a supplier', () => {
  it('Scenario: archive Shwe Hla Trading — 200 with archived_at, the DRAFT purchase keeps its supplier, the list drops it, Show archived lists it', async () => {
    const { purchaseId } = await draftPurchase(t.prisma, {
      supplier: SHWE,
      lines: [
        {
          branch: FIXTURE_IDS.branches.B3,
          product: PRODUCT.HAIR_COLOUR_BLACK,
          quantity: 5,
          unitCost: 9000n as Mmk,
        },
      ],
    });
    const res = await post(`${SHWE}/archive`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ archived_at: expect.any(String) });
    expect(
      (await t.prisma.purchases.findUniqueOrThrow({ where: { id: purchaseId } })).supplier_id,
    ).toBe(SHWE);
    expect(names((await list()).body)).toStrictEqual([]);
    const archived = await list('?include_archived=true');
    expect(archived.body.items).toMatchObject([
      { name: 'Shwe Hla Trading', archived_at: res.body.archived_at },
    ]);
    expect(await trail.rows()).toMatchObject([
      { action: 'supplier.archive', branch_id: null, before_data: { archived_at: null } },
    ]);
  });

  it('archiving twice answers 200 with the same archived_at and writes one audit row', async () => {
    const first = await post(`${SHWE}/archive`);
    t.clock?.set(new Date('2026-10-05T10:05:00+06:30'));
    const second = await post(`${SHWE}/archive`);
    expect(second.status).toBe(200);
    expect(second.body.archived_at).toBe(first.body.archived_at);
    expect((await trail.rows()).map((r) => r.action)).toStrictEqual(['supplier.archive']);
  });

  it('restore keeps the stored status, writes one audit row; a restore of a non-archived supplier is 200 with none', async () => {
    await patch(SHWE, { status: 0, expected_updated_at: await current(SHWE) });
    t.clock?.set(new Date('2026-10-05T10:01:00+06:30')); // the audit rows are read in time order
    await post(`${SHWE}/archive`);
    t.clock?.set(new Date('2026-10-05T10:02:00+06:30'));
    const restored = await post(`${SHWE}/restore`);
    expect(restored.status).toBe(200);
    expect(restored.body).toMatchObject({ archived_at: null, status: 0 });
    const again = await post(`${SHWE}/restore`);
    expect(again.status).toBe(200);
    expect((await trail.rows()).map((r) => r.action)).toStrictEqual([
      'supplier.update',
      'supplier.archive',
      'supplier.restore',
    ]);
  });

  it('a restore while another supplier holds the name is 409 already_exists and stays archived', async () => {
    await post(`${SHWE}/archive`);
    expect((await create({ name: 'Shwe Hla Trading' })).status).toBe(201);
    const res = await post(`${SHWE}/restore`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'already_exists' });
    expect((await row(SHWE)).archived_at).not.toBeNull();
  });

  it('Scenario: edit an archived supplier is 404; archive an unknown supplier is 404; a non-uuid id is 404', async () => {
    await post(`${SHWE}/archive`);
    const stale = await patch(SHWE, { notes: 'x', expected_updated_at: await current(SHWE) });
    expect(stale.status).toBe(404);
    expect(stale.body).toMatchObject({ code: 'not_found' });
    expect((await post(`${randomUUID()}/archive`)).status).toBe(404);
    expect((await post('not-a-uuid/restore')).status).toBe(404);
    expect((await row(SHWE)).notes).toBeNull();
  });
});
