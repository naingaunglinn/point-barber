'use client';

import { useCan } from '../session/grants';

// add-product-catalogue — who reaches what on Stock › Products and its category panel (design D11 ·
// AD-PERM-02 · AD-PERM-03 · P6-RULE-01): categories and products are one company master with the `product.*`
// codes, so every write needs its code at company scope. Any code at any scope opens the screen, read-only
// without company scope. The screens never show a control the API refuses; the API checks every request.

/** The four product codes (permissions.json) — `grants.anyOf('product')`. */
export const PRODUCT_CODES = [
  'product.view',
  'product.create',
  'product.update',
  'product.delete',
] as const;

export interface ProductAccess {
  /** Any product code at any scope: the menu item, the list, the categories and the product page. */
  readonly any: boolean;
  /** `product.create` at company scope: Add product, Add category. */
  readonly create: boolean;
  /** `product.update` at company scope: edit, rename, reorder. */
  readonly update: boolean;
  /** `product.delete` at company scope: Archive and Restore. */
  readonly archive: boolean;
}

export function useProductAccess(): ProductAccess {
  const can = useCan();
  return {
    any: PRODUCT_CODES.some((code) => can(code)),
    create: can('product.create', { level: 'company' }),
    update: can('product.update', { level: 'company' }),
    archive: can('product.delete', { level: 'company' }),
  };
}
