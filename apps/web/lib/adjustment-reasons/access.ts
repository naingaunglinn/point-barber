'use client';

import { useCan } from '../session/grants';

// add-product-catalogue — who reaches what on Settings › Stock adjustment reasons (AD-PERM-02 · AD-PERM-03 ·
// API-PERM-07 · design D2 / D11): a company master, so every write needs its code at company scope; the screen
// never shows a control the API refuses. The API checks every request.

/** The four reason codes (permissions.json): any of them, at any scope, opens the screen. */
export const ADJUSTMENT_REASON_CODES = [
  'stock_adjustment_reason.view',
  'stock_adjustment_reason.create',
  'stock_adjustment_reason.update',
  'stock_adjustment_reason.delete',
] as const;

export interface AdjustmentReasonAccess {
  /** Any reason code (stock_adjustment_reason.view⁺): the menu item and the list, disabled rows included. */
  readonly any: boolean;
  /** `stock_adjustment_reason.create` at company scope: Add reason. */
  readonly create: boolean;
  /** `stock_adjustment_reason.update` at company scope: Rename and the order controls. */
  readonly update: boolean;
  /** `stock_adjustment_reason.delete` at company scope: Disable / Enable (P6.RSN.04). */
  readonly toggle: boolean;
}

export function useAdjustmentReasonAccess(): AdjustmentReasonAccess {
  const can = useCan();
  return {
    any: ADJUSTMENT_REASON_CODES.some((code) => can(code)),
    create: can('stock_adjustment_reason.create', { level: 'company' }),
    update: can('stock_adjustment_reason.update', { level: 'company' }),
    toggle: can('stock_adjustment_reason.delete', { level: 'company' }),
  };
}
