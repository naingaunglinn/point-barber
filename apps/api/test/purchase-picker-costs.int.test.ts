import { randomUUID } from 'node:crypto';

import { type Mmk, ScopeType, moneyToWire } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  type Callers,
  NOW,
  type PurchaseClient,
  archivedSupplier,
  branches,
  employees,
  line,
  p1Body,
  p2Body,
  productPurchaseCategory,
  products,
  purchaseClient,
  signInPeople,
  suppliers,
} from './builders/purchases.js';
import { clearShifts, scenarioOpeningStock } from './builders/stock.js';
import { assignRole } from './helpers/roles.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-purchases tasks 4.5 and 4.6 — the supplier picker (P6.SUP.02 · owner D2 · PU9 ★) and the last purchase cost
// of a product (P6.PRD.04 · P6-RULE-01 · F-P6-03 · PU8 ★ · reading 2): who may read the picker, which suppliers it
// offers, which cost a caller may see (only the lines at the branches of their own `purchase` scope) and the
// tie-break `purchased_at`, `posted_at`, line id. Clock `2026-10-05T10:00:00+06:30`, moved as the steps name.

let s: SeededApp;
let c: PurchaseClient;
let who: Callers;

const at = (instant: string) => s.clock?.set(new Date(instant));

beforeAll(async () => {
  s = await seededApp(NOW);
  await clearShifts(s.prisma, '2026-10-05', NOW);
  await scenarioOpeningStock(s.prisma);
  await productPurchaseCategory(s.prisma);
  c = purchaseClient(s);
  who = await signInPeople(s);
}, 60_000);
afterAll(() => s.close());

describe('add-purchases · inventory · The supplier picker (P6.SUP.02)', () => {
  const pick = async (query: string, caller = who.hnin) => {
    const res = await c.get(`/suppliers/picker${query}`, caller);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { items: { id: string; name: string }[] }).items;
  };

  it('a manager searches: q=shwe finds Shwe Hla Trading, with id and name only', async () => {
    expect(await pick('?q=shwe')).toStrictEqual([
      { id: suppliers.SHWE_HLA, name: 'Shwe Hla Trading' },
    ]);
    expect(await pick('?q=HLA%20TRAD')).toHaveLength(1);
    expect(await pick('?q=nothing-like-this')).toStrictEqual([]);
  });

  it('a barber with no purchase code may use it; an anonymous caller may not', async () => {
    expect((await pick('', who.aung)).map((row) => row.name)).toStrictEqual(['Shwe Hla Trading']);
    expect((await c.get('/suppliers/picker')).status).toBe(401);
  });

  it('an archived and an INACTIVE supplier are left out; the order is by name', async () => {
    await archivedSupplier(s.prisma);
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    await s.prisma.suppliers.create({
      data: { id: randomUUID(), company_id: company.id, name: 'Dormant Traders', status: 0 },
    });
    await s.prisma.suppliers.create({
      data: { id: randomUUID(), company_id: company.id, name: 'Aung Barber Supply', status: 1 },
    });
    expect((await pick('', who.aung)).map((row) => row.name)).toStrictEqual([
      'Aung Barber Supply',
      'Shwe Hla Trading',
    ]);
  });

  it('a % or _ in q is text, not a wildcard', async () => {
    expect(await pick('?q=%25')).toStrictEqual([]);
    expect(await pick('?q=_')).toStrictEqual([]);
  });

  it('101 suppliers answer 100', async () => {
    const company = await s.prisma.companies.findFirstOrThrow({ select: { id: true } });
    await s.prisma.suppliers.createMany({
      data: Array.from({ length: 100 }, (_, n) => ({
        id: randomUUID(),
        company_id: company.id,
        name: `Bulk supplier ${String(n).padStart(3, '0')}`,
        status: 1,
      })),
    });
    const rows = await pick('');
    expect(rows).toHaveLength(100);
    expect(rows.map((row) => row.name)).toStrictEqual(
      [...rows.map((row) => row.name)].sort((a, b) => a.localeCompare(b)),
    );
  });
});

describe('add-purchases · inventory · The last purchase cost of a product (P6.PRD.04)', () => {
  interface Created {
    id: string;
    updated_at: string;
    total_amount: number;
  }
  const make = async (
    body: object,
    caller: { cookie: string },
    createdAt: string,
    postAt: string,
  ) => {
    at(createdAt);
    const created = (await c.post('/purchases', body, caller)).body as Created;
    at(postAt);
    const posted = await c.post(
      `/purchases/${created.id}/post`,
      { expected_total_amount: created.total_amount, expected_updated_at: created.updated_at },
      who.kyawZin,
    );
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    return created.id;
  };
  const cost = async (product: string, caller: { cookie: string }) => {
    const res = await c.get(`/products/${product}`, caller);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body as { last_unit_cost_amount: number | null }).last_unit_cost_amount;
  };

  beforeAll(async () => {
    await make(p1Body(), who.hnin, '2026-10-05T09:00:00+06:30', '2026-10-05T10:00:00+06:30');
    await make(p2Body(), who.kyawZin, '2026-10-05T10:30:00+06:30', '2026-10-05T11:00:00+06:30');
  }, 60_000);

  it('Hair colour black: 0 for the Admin (P2 L4, 10:30 AM after P1 L1, 8:30 AM), 9,000 for Ma Hnin (B3 only)', async () => {
    expect(await cost(products.HAIR_COLOUR_BLACK, who.kyawZin)).toBe(0);
    expect(await cost(products.HAIR_COLOUR_BLACK, who.hnin)).toBe(9_000);
  });

  it('a user with a product code only sees null; so does a caller with no cost line at their branches', async () => {
    await assignRole(s.prisma, {
      name: 'Product viewer',
      employeeId: employees.E004,
      codes: ['product.view'],
      scope: ScopeType.COMPANY,
    });
    expect(await cost(products.HAIR_COLOUR_BLACK, who.aung)).toBeNull();
    // Ko Zaw (B1): Hair colour black was bought at B3 and B2 only.
    expect(await cost(products.HAIR_COLOUR_BLACK, who.zaw)).toBeNull();
  });

  it('the scope bites: Ko Zaw (B1) sees the B1 Pomade cost, not a later B3 purchase; the Admin sees the later one', async () => {
    await make(
      {
        purchased_at: '2026-10-05T10:30:00+06:30',
        items: [line(branches.B3, products.POMADE, 1, 7_000)],
      },
      who.kyawZin,
      '2026-10-05T11:20:00+06:30',
      '2026-10-05T11:30:00+06:30',
    );
    // Same purchase time as P2 (10:30 AM): the later post (11:30 AM) wins for the Admin and for Ma Hnin.
    expect(await cost(products.POMADE, who.kyawZin)).toBe(7_000);
    expect(await cost(products.POMADE, who.hnin)).toBe(7_000);
    expect(await cost(products.POMADE, who.zaw)).toBe(6_000);
  });

  it('the purchase time decides before the post time: an earlier purchase posted last does not win', async () => {
    await make(
      {
        purchased_at: '2026-10-05T09:00:00+06:30',
        items: [line(branches.B3, products.POMADE, 1, 1_234)],
      },
      who.kyawZin,
      '2026-10-05T11:40:00+06:30',
      '2026-10-05T11:45:00+06:30',
    );
    expect(await cost(products.POMADE, who.kyawZin)).toBe(7_000);
  });

  it('the same purchase time and post time: the higher line id wins', async () => {
    const id = await make(
      {
        purchased_at: '2026-10-05T12:00:00+06:30',
        items: [
          line(branches.B1, products.SHAMPOO, 1, 1_111),
          line(branches.B3, products.SHAMPOO, 1, 2_222),
        ],
      },
      who.kyawZin,
      '2026-10-05T12:10:00+06:30',
      '2026-10-05T12:30:00+06:30',
    );
    const lines = await s.prisma.purchase_items.findMany({ where: { purchase_id: id } });
    const [winner] = [...lines].sort((a, b) => (a.id < b.id ? 1 : -1));
    expect(await cost(products.SHAMPOO, who.kyawZin)).toBe(
      moneyToWire((winner?.unit_cost_amount ?? 0n) as Mmk),
    );
  });
});
