import {
  type BranchStockSummary,
  type Grant,
  type MeResponse,
  type Product,
  type ProductCategory,
  type ProductListItem,
  type Supplier,
  BranchStatus,
  ProductCategoryStatus,
  ProductStatus,
  ScopeType,
  SupplierStatus,
  productCategorySchema,
  productListItemSchema,
  productSchema,
  supplierSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { IDS, meOf } from './pos-fixtures';

// add-product-catalogue — the people and whole DTOs of the catalogue screens' tests (design D3 scenario rows ·
// spec-fixtures): U Kyaw Zin is Admin at company scope, Ma Hnin the seed Manager of B3 (`product.view`,
// `supplier.view`), Ko Aung a Barber of B3 (no catalogue code), Ko Zaw "Catalogue editor" / "Catalogue viewer" at
// B1 only. Each DTO is parsed with the strict response schema, so a test never feeds a screen a shape the API
// cannot answer.

export const CATALOGUE_IDS = {
  B1: FIXTURE_IDS.branches.B1,
  B3: IDS.B3,
  STYLING: FIXTURE_IDS.productCategories.STYLING,
  HAIR_COLOUR: FIXTURE_IDS.productCategories.HAIR_COLOUR,
  HAIR_CARE: FIXTURE_IDS.productCategories.HAIR_CARE,
  POMADE: FIXTURE_IDS.products.POMADE,
  HAIR_COLOUR_BLACK: FIXTURE_IDS.products.HAIR_COLOUR_BLACK,
  SHAMPOO: FIXTURE_IDS.products.SHAMPOO,
  SHWE_HLA: FIXTURE_IDS.suppliers.SHWE_HLA,
  GOLDEN_COMB: '0199a3f2-0000-7000-8013-000000000002',
} as const;

const AT = '2026-10-01T09:00:00.000+06:30';
const company = (code: string): Grant => ({ code, scope_type: ScopeType.COMPANY, branch_ids: [] });
const at = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});
const CODES = ['view', 'create', 'update', 'delete'] as const;
const codes = (prefix: string) => CODES.map((action) => `${prefix}.${action}`);

const B1_SUMMARY = {
  id: CATALOGUE_IDS.B1,
  code: 'B1',
  name_mm: 'ပွိုင့် ၁.၀',
  name_en: 'Point 1.0',
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
} as const;

const B3 = {
  id: CATALOGUE_IDS.B3,
  code: 'B3',
  name_mm: 'ပွိုင့် ၃.၀',
  name_en: 'Point 3.0',
  phone: null,
  status: BranchStatus.ACTIVE,
  is_public: true,
} as const;

export const PEOPLE: Readonly<
  Record<'kyawZin' | 'hnin' | 'aung' | 'viewer' | 'editor', MeResponse>
> = {
  kyawZin: meOf({
    grants: [...codes('product'), ...codes('supplier'), 'stock.view', 'stock.update'].map(company),
    branches_in_scope: [B1_SUMMARY, B3],
  }),
  hnin: meOf({
    grants: ['product.view', 'supplier.view', 'stock.view', 'stock.update'].map((code) =>
      at(code, CATALOGUE_IDS.B3),
    ),
  }),
  aung: meOf({ grants: [at('stock.usage', CATALOGUE_IDS.B3)] }),
  /** "Catalogue viewer" at B1. */
  viewer: meOf({
    grants: ['product.view', 'supplier.view'].map((code) => at(code, CATALOGUE_IDS.B1)),
    branches_in_scope: [B1_SUMMARY],
  }),
  /** "Catalogue editor" at B1: every code, but through a branch-scope assignment. */
  editor: meOf({
    grants: [...codes('product'), ...codes('supplier')].map((code) => at(code, CATALOGUE_IDS.B1)),
    branches_in_scope: [B1_SUMMARY],
  }),
};

export function categoryOf(
  key: 'STYLING' | 'HAIR_COLOUR' | 'HAIR_CARE',
  overrides: Partial<ProductCategory> = {},
): ProductCategory {
  const names = {
    STYLING: ['ဆံပင်ပုံသွင်း', 'Styling'],
    HAIR_COLOUR: ['ဆံပင်ဆေး', 'Hair colour'],
    HAIR_CARE: ['ဆံပင်ထိန်း', 'Hair care'],
  } as const;
  const order = { STYLING: 1, HAIR_COLOUR: 2, HAIR_CARE: 3 } as const;
  return productCategorySchema.parse({
    id: CATALOGUE_IDS[key],
    name_mm: names[key][0],
    name_en: names[key][1],
    sort_order: order[key],
    status: ProductCategoryStatus.ACTIVE,
    archived_at: null,
    product_count: 1,
    updated_at: AT,
    ...overrides,
  });
}

export const CATEGORIES = [
  categoryOf('STYLING'),
  categoryOf('HAIR_COLOUR'),
  categoryOf('HAIR_CARE'),
] as const;

const PRODUCTS = {
  POMADE: {
    category: 'STYLING',
    name_mm: 'ပိုမိတ်',
    name_en: 'Pomade',
    sku: 'PMD-001',
    sellable: true,
    price: 12_000,
    threshold: 3,
  },
  HAIR_COLOUR_BLACK: {
    category: 'HAIR_COLOUR',
    name_mm: 'ဆံပင်ဆေး အနက်',
    name_en: 'Hair colour black',
    sku: 'HC-BLK',
    sellable: false,
    price: null,
    threshold: 2,
  },
  SHAMPOO: {
    category: 'HAIR_CARE',
    name_mm: 'ခေါင်းလျှော်ရည်',
    name_en: 'Shampoo',
    sku: null,
    sellable: false,
    price: null,
    threshold: 2,
  },
} as const;

export type ProductKey = keyof typeof PRODUCTS;

function base(key: ProductKey) {
  const p = PRODUCTS[key];
  return {
    id: CATALOGUE_IDS[key],
    category_id: CATALOGUE_IDS[p.category],
    name_mm: p.name_mm,
    name_en: p.name_en,
    sku: p.sku,
    is_sellable: p.sellable,
    sell_price_amount: p.price,
    default_low_stock_threshold: p.threshold,
    status: ProductStatus.ACTIVE,
    archived_at: null,
    stock: null,
    updated_at: AT,
  };
}

export function listItemOf(
  key: ProductKey,
  overrides: Partial<ProductListItem> = {},
): ProductListItem {
  return productListItemSchema.parse({ ...base(key), ...overrides });
}

/** A branch's stock row; the state follows the quantity and the threshold as the API's `StockSummary` does. */
export function stockOf(
  quantity: number,
  overrides: Partial<BranchStockSummary> = {},
): BranchStockSummary {
  const threshold = overrides.effective_threshold ?? 3;
  return {
    branch_id: CATALOGUE_IDS.B3,
    quantity_on_hand: quantity,
    low_stock_threshold: null,
    effective_threshold: threshold,
    state: quantity < 0 ? 'negative' : quantity <= threshold ? 'low' : 'ok',
    incoming_quantity: 0,
    outgoing_in_transit_quantity: 0,
    ...overrides,
  };
}

export function productOf(key: ProductKey, overrides: Partial<Product> = {}): Product {
  const category = categoryOf(PRODUCTS[key].category);
  return productSchema.parse({
    ...base(key),
    category: { id: category.id, name_mm: category.name_mm, name_en: category.name_en },
    branches: [stockOf(3)],
    in_transit_quantity: 0,
    last_unit_cost_amount: null,
    created_at: AT,
    ...overrides,
  });
}

export function supplierOf(
  key: 'SHWE_HLA' | 'GOLDEN_COMB',
  overrides: Partial<Supplier> = {},
): Supplier {
  const rows = {
    SHWE_HLA: ['Shwe Hla Trading', '09 450 000 222', 'No. 5, Supply Road, Yangon'],
    GOLDEN_COMB: ['Golden Comb Supplies', '09 450 000 333', null],
  } as const;
  return supplierSchema.parse({
    id: CATALOGUE_IDS[key],
    name: rows[key][0],
    phone: rows[key][1],
    address: rows[key][2],
    notes: null,
    status: SupplierStatus.ACTIVE,
    archived_at: null,
    created_at: AT,
    updated_at: AT,
    ...overrides,
  });
}
