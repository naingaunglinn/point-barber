import { z } from 'zod';

import {
  type Product,
  type ProductCreate,
  type ProductUpdate,
  ProductStatus,
  catalogueCode,
  productCreateSchema,
  productUpdateSchema,
} from '@point/shared';

// add-product-catalogue — the product form's values and the bodies they become (P6.PRD.03 / 05 · AD-FORM-03
// / 04 · design D8 · D11b). Every value is its input's text or choice, named like the body member it becomes,
// so an error of the API's schema lands under its input. The body is checked by the API's own schema; an
// edit sends only the members whose input changed, and `expected_updated_at` (API-IDEM-04). The price is
// asked for only while the product is sold to customers (P6-RULE-05).

/** `is_sellable` as the form's two-option choice: Sold to customers / Shop use. */
export const SALE = { SOLD: 'true', SHOP_USE: 'false' } as const;
type Sale = (typeof SALE)[keyof typeof SALE];
/** `status` as the form's choice. */
export const STATUS = { ACTIVE: '1', INACTIVE: '0' } as const;
type Status = (typeof STATUS)[keyof typeof STATUS];

export interface ProductFormValues {
  category_id: string;
  name_mm: string;
  name_en: string;
  sku: string;
  is_sellable: Sale;
  /** Whole kyats as digits; empty while Shop use. */
  sell_price_amount: string;
  default_low_stock_threshold: string;
  status: Status;
}

/** The inputs of the form, by name. */
export const PRODUCT_FIELDS = [
  'category_id',
  'name_mm',
  'name_en',
  'sku',
  'is_sellable',
  'sell_price_amount',
  'default_low_stock_threshold',
  'status',
] as const satisfies readonly (keyof ProductFormValues)[];

export function emptyProductValues(): ProductFormValues {
  return {
    category_id: '',
    name_mm: '',
    name_en: '',
    sku: '',
    is_sellable: SALE.SOLD,
    sell_price_amount: '',
    default_low_stock_threshold: '',
    status: STATUS.ACTIVE,
  };
}

/** The inputs of a stored product. */
export function productValues(product: Product): ProductFormValues {
  return {
    category_id: product.category_id,
    name_mm: product.name_mm,
    name_en: product.name_en ?? '',
    sku: product.sku ?? '',
    is_sellable: product.is_sellable ? SALE.SOLD : SALE.SHOP_USE,
    sell_price_amount: product.sell_price_amount === null ? '' : String(product.sell_price_amount),
    default_low_stock_threshold:
      product.default_low_stock_threshold === null
        ? ''
        : String(product.default_low_stock_threshold),
    status: product.status === ProductStatus.ACTIVE ? STATUS.ACTIVE : STATUS.INACTIVE,
  };
}

const blank = (text: string) => text.trim() === '';
/** A digit text as the number the API takes; anything else stays text, so the schema names the fault. */
const numberOf = (text: string): unknown => (text.trim() === '' ? null : Number(text.trim()));

/** P6.PRD.03: the members of the inputs; a blank optional one is left out, Shop use sends no price. */
export function createBody(values: ProductFormValues): Record<string, unknown> {
  const sold = values.is_sellable === SALE.SOLD;
  return {
    category_id: values.category_id,
    name_mm: values.name_mm,
    ...(blank(values.name_en) ? {} : { name_en: values.name_en }),
    ...(blank(values.sku) ? {} : { sku: values.sku }),
    is_sellable: sold,
    ...(sold ? { sell_price_amount: numberOf(values.sell_price_amount) } : {}),
    ...(blank(values.default_low_stock_threshold)
      ? {}
      : { default_low_stock_threshold: numberOf(values.default_low_stock_threshold) }),
  };
}

/**
 * P6.PRD.05: the changed members and `expected_updated_at`. A cleared English name, SKU or threshold is null;
 * Shop use sends `is_sellable` only (the API clears the price); a price is sent when it changed or when the
 * product turns to Sold to customers.
 */
export function updateBody(
  values: ProductFormValues,
  stored: ProductFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.category_id !== stored.category_id) body.category_id = values.category_id;
  if (values.name_mm !== stored.name_mm) body.name_mm = values.name_mm;
  if (values.name_en !== stored.name_en)
    body.name_en = blank(values.name_en) ? null : values.name_en;
  if (values.sku !== stored.sku) body.sku = blank(values.sku) ? null : values.sku;
  if (values.is_sellable !== stored.is_sellable)
    body.is_sellable = values.is_sellable === SALE.SOLD;
  const sold = values.is_sellable === SALE.SOLD;
  if (
    sold &&
    (values.is_sellable !== stored.is_sellable ||
      values.sell_price_amount !== stored.sell_price_amount)
  )
    body.sell_price_amount = numberOf(values.sell_price_amount);
  if (values.default_low_stock_threshold !== stored.default_low_stock_threshold)
    body.default_low_stock_threshold = numberOf(values.default_low_stock_threshold);
  if (values.status !== stored.status) body.status = Number(values.status);
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

/** The inputs whose text differs from the stored product's: what a person typed (kept through a Reload). */
export function editedMembers(
  values: ProductFormValues,
  stored: ProductFormValues,
): Partial<ProductFormValues> {
  const edited: Partial<ProductFormValues> = {};
  for (const member of PRODUCT_FIELDS) {
    if (values[member] !== stored[member]) Object.assign(edited, { [member]: values[member] });
  }
  return edited;
}

/** True when the update would send nothing but `expected_updated_at`. */
export const isUnchanged = (body: object): boolean => Object.keys(body).length === 1;

/**
 * The form's schema around the API's: the two fields the form asks for before it (a category, and a price while
 * sold) and then the API's own schema on the body, all in one pass, so every message shows at once. A field the
 * form already asked for is not reported again by the API's schema.
 */
function withRequired<B>(
  make: (values: ProductFormValues) => Record<string, unknown>,
  schema: z.ZodType<B>,
): z.ZodType<B, ProductFormValues> {
  return z.custom<ProductFormValues>().transform((values, ctx): B => {
    const message = catalogueCode('required').error;
    const asked = new Set<string>();
    const ask = (member: 'category_id' | 'sell_price_amount') => {
      asked.add(member);
      ctx.addIssue({ code: 'custom', message, path: [member] });
    };
    if (blank(values.category_id)) ask('category_id');
    if (values.is_sellable === SALE.SOLD && blank(values.sell_price_amount))
      ask('sell_price_amount');
    const parsed = schema.safeParse(make(values));
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        if (!asked.has(String(issue.path[0])))
          ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
      }
    }
    return parsed.success && asked.size === 0 ? parsed.data : z.NEVER;
  });
}

/** The create form's schema: the inputs → the body → `productCreateSchema`. */
export const createFormSchema: z.ZodType<ProductCreate, ProductFormValues> = withRequired(
  createBody,
  productCreateSchema,
);

/** The edit form's schema for one stored product: the changed members → `productUpdateSchema`. */
export function updateFormSchema(
  stored: ProductFormValues,
  expectedUpdatedAt: string,
): z.ZodType<ProductUpdate, ProductFormValues> {
  return withRequired(
    (values) => updateBody(values, stored, expectedUpdatedAt),
    productUpdateSchema,
  );
}
