'use client';

import { useCan } from '../session/grants';

// add-product-catalogue — who reaches what on Stock › Suppliers (design D11 · AD-PERM-02 · AD-PERM-03): a
// company master with the `supplier.*` codes, every write at company scope; any code opens the screen.

/** The four supplier codes (permissions.json) — `grants.anyOf('supplier')`. */
export const SUPPLIER_CODES = [
  'supplier.view',
  'supplier.create',
  'supplier.update',
  'supplier.delete',
] as const;

export interface SupplierAccess {
  /** Any supplier code at any scope: the menu item and the list. */
  readonly any: boolean;
  /** `supplier.create` at company scope: Add supplier. */
  readonly create: boolean;
  /** `supplier.update` at company scope: the form's Save. */
  readonly update: boolean;
  /** `supplier.delete` at company scope: Archive and Restore. */
  readonly archive: boolean;
}

export function useSupplierAccess(): SupplierAccess {
  const can = useCan();
  return {
    any: SUPPLIER_CODES.some((code) => can(code)),
    create: can('supplier.create', { level: 'company' }),
    update: can('supplier.update', { level: 'company' }),
    archive: can('supplier.delete', { level: 'company' }),
  };
}
