import {
  type Grant,
  type MeResponse,
  type ProductPick,
  type StockLevel,
  type StockMovement,
  AdjustmentReasonStatus,
  ProductCategoryStatus,
  MovementType,
  ProductStatus,
  ScopeType,
  productPickSchema,
  stockLevelSchema,
  stockMovementSchema,
} from '@point/shared';
import { vi } from 'vitest';

import { IDS, meOf } from './pos-fixtures';
import { json } from './render';
import { isLenient, unroutedError } from './unrouted';

// add-stock-levels-usage part B1 — whole DTOs of the stock screens' tests (spec-fixtures: B3 holds Pomade 5,
// Hair colour black 3 and Shampoo 3, thresholds 3 / 2 / 2). Each builder parses its result with the strict
// response schema, so a test never feeds a screen a shape the API cannot answer.

export const STOCK_IDS = {
  B3: IDS.B3,
  B1: '0199a3f2-0000-7000-8001-0000000000b1',
  POMADE: '0199a3f2-0000-7000-8012-000000000001',
  HAIR_COLOUR_BLACK: '0199a3f2-0000-7000-8012-000000000002',
  SHAMPOO: '0199a3f2-0000-7000-8012-000000000003',
  STYLING: '0199a3f2-0000-7000-8011-000000000001',
  HAIR_CARE: '0199a3f2-0000-7000-8011-000000000003',
  DAMAGED: '0199a3f2-0000-7000-8014-000000000001',
  LOST: '0199a3f2-0000-7000-8014-000000000002',
  ENTRY_ERROR: '0199a3f2-0000-7000-8014-000000000003',
} as const;

const PRODUCTS = {
  POMADE: {
    name_mm: 'ပိုမိတ်',
    name_en: 'Pomade',
    sku: 'PMD-001',
    sellable: true,
    category: STOCK_IDS.STYLING,
  },
  HAIR_COLOUR_BLACK: {
    name_mm: 'ဆံပင်ဆေး အနက်',
    name_en: 'Hair colour black',
    sku: 'HC-BLK',
    sellable: false,
    category: STOCK_IDS.HAIR_CARE,
  },
  SHAMPOO: {
    name_mm: 'ခေါင်းလျှော်ရည်',
    name_en: 'Shampoo',
    sku: null,
    sellable: false,
    category: STOCK_IDS.HAIR_CARE,
  },
} as const;

export function levelOf(
  product: keyof typeof PRODUCTS,
  overrides: Partial<StockLevel> = {},
): StockLevel {
  const p = PRODUCTS[product];
  const quantity = overrides.quantity_on_hand ?? 5;
  const threshold = overrides.effective_threshold ?? 3;
  return stockLevelSchema.parse({
    branch_id: STOCK_IDS.B3,
    product: {
      id: STOCK_IDS[product],
      name_mm: p.name_mm,
      name_en: p.name_en,
      sku: p.sku,
      is_sellable: p.sellable,
      category_id: p.category,
    },
    quantity_on_hand: quantity,
    low_stock_threshold: null,
    effective_threshold: threshold,
    state: quantity < 0 ? 'negative' : quantity <= threshold ? 'low' : 'ok',
    incoming_quantity: 0,
    low_stock_notified_at: null,
    updated_at: '2026-10-01T09:00:00.000+06:30',
    ...overrides,
  });
}

export function pickOf(
  product: keyof typeof PRODUCTS,
  overrides: Partial<ProductPick> = {},
): ProductPick {
  const p = PRODUCTS[product];
  return productPickSchema.parse({
    id: STOCK_IDS[product],
    category_id: p.category,
    name_mm: p.name_mm,
    name_en: p.name_en,
    sku: p.sku,
    is_sellable: p.sellable,
    status: ProductStatus.ACTIVE,
    quantity_on_hand: 5,
    state: 'ok',
    recent: false,
    ...overrides,
  });
}

export const USERS = {
  AUNG: '0199a3f2-0000-7000-8003-0000000000a1',
  HNIN: '0199a3f2-0000-7000-8003-0000000000a2',
} as const;

/** One movement as the API answers it (P6.STK.03): a usage of 1 by Ko Aung unless overridden. */
export function movementOf(
  id: string,
  product: keyof typeof PRODUCTS,
  overrides: Partial<StockMovement> = {},
): StockMovement {
  const p = PRODUCTS[product];
  return stockMovementSchema.parse({
    id,
    branch_id: STOCK_IDS.B3,
    product: {
      id: STOCK_IDS[product],
      name_mm: p.name_mm,
      name_en: p.name_en,
      sku: p.sku,
      is_sellable: p.sellable,
      category_id: p.category,
    },
    movement_type: MovementType.USAGE_OUT,
    quantity_delta: -1,
    balance_after: 4,
    reference: null,
    adjustment_reason: null,
    note: null,
    occurred_at: '2026-10-05T10:00:00.000+06:30',
    business_date: '2026-10-05',
    recorded_by: { user_id: USERS.AUNG, display_name: 'Ko Aung' },
    created_at: '2026-10-05T10:00:00.000+06:30',
    ...overrides,
  });
}

export const CATEGORIES = {
  items: [
    { id: STOCK_IDS.STYLING, name_mm: 'ဆံပင်ပုံသွင်း', name_en: 'Styling' },
    { id: STOCK_IDS.HAIR_CARE, name_mm: 'ဆံပင်ထိန်း', name_en: 'Hair care' },
  ].map((c, i) => ({
    ...c,
    sort_order: i + 1,
    status: ProductCategoryStatus.ACTIVE,
    archived_at: null,
    product_count: 1,
    updated_at: '2026-10-01T09:00:00.000+06:30',
  })),
};

export const REASONS = {
  items: [
    ['DAMAGED', 'ပျက်စီး', 'Damaged'],
    ['LOST', 'ပျောက်', 'Lost'],
    ['ENTRY_ERROR', 'ရိုက်မှား', 'Entry error'],
  ].map(([key, mm, en], i) => ({
    id: STOCK_IDS[key as 'DAMAGED' | 'LOST' | 'ENTRY_ERROR'],
    name_mm: mm,
    name_en: en,
    sort_order: i + 1,
    status: AdjustmentReasonStatus.ACTIVE,
    used_by_setting: null,
    updated_at: '2026-10-01T09:00:00.000+06:30',
  })),
};

const grant = (code: string, ...branchIds: string[]): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: branchIds,
});

/** Ma Hnin, the manager of B3: every stock code there. */
export const HNIN: MeResponse = meOf({
  grants: ['stock.view', 'stock.update', 'stock.usage', 'stock.adjust'].map((code) =>
    grant(code, STOCK_IDS.B3),
  ),
});
/** Ko Aung, a barber of B3: `stock.usage` only (read-only levels). */
export const AUNG: MeResponse = meOf({ grants: [grant('stock.usage', STOCK_IDS.B3)] });
/** Ko Zaw with the test role "Stock watcher": `stock.view` at B3 only. */
export const WATCHER: MeResponse = meOf({ grants: [grant('stock.view', STOCK_IDS.B3)] });
/** A user with only `product.view`: no stock code. */
export const VIEWER: MeResponse = meOf({ grants: [grant('product.view', STOCK_IDS.B3)] });

type Handler = (url: URL, init: RequestInit | undefined) => Response | Promise<Response>;

/** Answers `fetch` by method and path (the query is read by the handler); an unrouted call throws, naming the URL, and fails the test (test/unrouted.ts). */
export function stockFetch(
  fetchMock: ReturnType<typeof vi.fn<typeof fetch>>,
  routes: Record<string, Handler>,
) {
  const calls: { method: string; url: URL; init: RequestInit | undefined }[] = [];
  fetchMock.mockImplementation(async (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    calls.push({ method, url, init });
    const route = routes[`${method} ${url.pathname.replace(/^\/api\/v1/, '')}`];
    if (route === undefined) {
      if (isLenient()) return json(404, { code: 'not_found', request_id: '' });
      throw unroutedError(method, `${url.pathname}${url.search}`);
    }
    return route(url, init);
  });
  return calls;
}
