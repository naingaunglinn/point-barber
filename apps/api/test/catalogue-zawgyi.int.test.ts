import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  PC,
  PRODUCT,
  REASON,
  SUPPLIER,
  resetCategories,
  resetProducts,
  resetReasons,
  resetSuppliers,
} from './helpers/product-catalogue.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';

// add-product-catalogue task 6.1 — inventory "Zawgyi text is refused" on every create and edit route of the
// four masters (API-SHAPE-05 · design D8 / D10): each text member of D10 typed in Zawgyi answers 400
// `zawgyi_text` with the member in `errors[]` and stores nothing; Unicode Myanmar text is stored as sent.
// Monday 05/Oct/2026, 10:00 AM MMT.
const ZAWGYI = 'ေက်ာ္ထင္';
const UNICODE = 'ဆံပင်ဖယောင်း';

type Route = {
  readonly master: string;
  readonly members: readonly string[];
  /** A create body that passes the schema, with `over` on top. */
  readonly create: (over: Record<string, unknown>) => { path: string; body: object };
  /** An edit that passes the schema, with `over` on top. */
  readonly edit: (over: Record<string, unknown>) => Promise<{ path: string; body: object }>;
};

let t: SeededApp;
let cookie: string;

const iso = (row: { updated_at: Date }) => row.updated_at.toISOString();
const stamp = {
  category: async () =>
    iso(await t.prisma.product_categories.findUniqueOrThrow({ where: { id: PC.STYLING } })),
  product: async () =>
    iso(await t.prisma.products.findUniqueOrThrow({ where: { id: PRODUCT.POMADE } })),
  supplier: async () =>
    iso(await t.prisma.suppliers.findUniqueOrThrow({ where: { id: SUPPLIER.SHWE_HLA } })),
  reason: async () =>
    iso(await t.prisma.stock_adjustment_reasons.findUniqueOrThrow({ where: { id: REASON.LOST } })),
};

const routes: Route[] = [
  {
    master: 'product category',
    members: ['name_mm', 'name_en'],
    create: (over) => ({
      path: '/api/v1/product-categories',
      body: { name_mm: 'မုတ်ဆိတ်ရိတ်', name_en: 'Shaving', ...over },
    }),
    edit: async (over) => ({
      path: `/api/v1/product-categories/${PC.STYLING}`,
      body: { expected_updated_at: await stamp.category(), ...over },
    }),
  },
  {
    master: 'product',
    members: ['name_mm', 'name_en'],
    create: (over) => ({
      path: '/api/v1/products',
      body: { category_id: PC.STYLING, name_mm: 'ဆံပင်ဖယောင်း', is_sellable: false, ...over },
    }),
    edit: async (over) => ({
      path: `/api/v1/products/${PRODUCT.POMADE}`,
      body: { expected_updated_at: await stamp.product(), ...over },
    }),
  },
  {
    master: 'supplier',
    members: ['name', 'address', 'notes'],
    create: (over) => ({
      path: '/api/v1/suppliers',
      body: { name: 'Golden Comb Supplies', ...over },
    }),
    edit: async (over) => ({
      path: `/api/v1/suppliers/${SUPPLIER.SHWE_HLA}`,
      body: { expected_updated_at: await stamp.supplier(), ...over },
    }),
  },
  {
    master: 'adjustment reason',
    members: ['name_mm', 'name_en'],
    create: (over) => ({
      path: '/api/v1/stock-adjustment-reasons',
      body: { name_mm: 'သက်တမ်းကုန်', name_en: 'Expired', ...over },
    }),
    edit: async (over) => ({
      path: `/api/v1/stock-adjustment-reasons/${REASON.LOST}`,
      body: {
        expected_updated_at: await stamp.reason(),
        ...over,
      },
    }),
  },
];

const counts = async () =>
  JSON.stringify([
    await t.prisma.product_categories.count(),
    await t.prisma.products.count(),
    await t.prisma.suppliers.count(),
    await t.prisma.stock_adjustment_reasons.count(),
  ]);

beforeAll(async () => {
  t = await startSeededApp({ now: new Date('2026-10-05T10:00:00+06:30') });
  cookie = (await t.signIn('E001')).cookie;
});
beforeEach(async () => {
  await resetProducts(t.prisma);
  await resetSuppliers(t.prisma);
  await resetReasons(t.prisma);
  await resetCategories(t.prisma);
});
afterAll(async () => {
  await t.close();
});

describe.each(routes)(
  'add-product-catalogue · inventory · Zawgyi text is refused — $master',
  (route) => {
    it.each(route.members)(
      'create with %s in Zawgyi is 400 zawgyi_text and nothing is stored',
      async (member) => {
        const before = await counts();
        const { path, body } = route.create({ [member]: ZAWGYI });
        const res = await t.http.post(path).set('Cookie', cookie).send(body);
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({
          code: 'zawgyi_text',
          errors: [{ field: member, code: 'zawgyi_text' }],
        });
        expect(await counts()).toBe(before);
      },
    );

    it.each(route.members)(
      'edit with %s in Zawgyi is 400 zawgyi_text and nothing changes',
      async (member) => {
        const { path, body } = await route.edit({ [member]: ZAWGYI });
        const res = await t.http.patch(path).set('Cookie', cookie).send(body);
        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({
          code: 'zawgyi_text',
          errors: [{ field: member, code: 'zawgyi_text' }],
        });
      },
    );

    it('every Zawgyi member is listed once in errors[]', async () => {
      const over = Object.fromEntries(route.members.map((member) => [member, ZAWGYI]));
      const { path, body } = route.create(over);
      const res = await t.http.post(path).set('Cookie', cookie).send(body);
      expect(res.status).toBe(400);
      expect(res.body.errors.map((e: { field: string }) => e.field).sort()).toStrictEqual(
        [...route.members].sort(),
      );
    });

    it('Unicode Myanmar text is stored as sent', async () => {
      const { path, body } = route.create({ [route.members[0] ?? '']: `${UNICODE} ၁` });
      const res = await t.http.post(path).set('Cookie', cookie).send(body);
      expect(res.status).toBe(201);
      expect(res.body[route.members[0] ?? '']).toBe(`${UNICODE} ၁`);
    });
  },
);
