'use client';

import { useCan } from '../session/grants';

// Who reaches what on the Transfers screens (add-stock-transfers design D2 · D11 · AD-PERM-02 · AD-NAV-02 ·
// P6-RULE-01): any `transfer.*` code lists *Transfers* and opens the list; *New transfer* needs
// `transfer.create` at a sending branch. The transfer page is not gated by a code — the named receiver reaches
// it from Today without one — and what it offers (Edit, Send, Cancel, Receive) comes from the transfer's own
// `actions` and `can_receive`, which the API computes. The screens never show a control the API refuses; the
// API checks every request.

/** The six transfer codes (permissions.json). */
export const TRANSFER_CODES = [
  'transfer.view',
  'transfer.create',
  'transfer.update',
  'transfer.delete',
  'transfer.send',
  'transfer.receive',
] as const;

export interface TransferAccess {
  /** Any transfer code at any scope: the menu item and the list. */
  readonly any: boolean;
  /** `transfer.create` at the branch: *New transfer*, and the branch as a sending branch. */
  readonly canCreate: (branchId: string) => boolean;
  /** `transfer.create` at any branch. */
  readonly canCreateAny: boolean;
}

export function useTransferAccess(): TransferAccess {
  const can = useCan();
  return {
    any: TRANSFER_CODES.some((code) => can(code)),
    canCreate: (branchId) => can('transfer.create', { branchId }),
    canCreateAny: can('transfer.create'),
  };
}
