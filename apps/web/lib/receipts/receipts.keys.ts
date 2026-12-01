// The query keys of the receipts screens (CG-UI-07 · add-receipts-list-lookup design D4): every query and
// cache write of lib/receipts takes its key from here.

export type ReceiptKind = 'sale' | 'refund';

export const receiptKeys = {
  list: (branchId: string | undefined, date: string) => ['receipts', branchId, date] as const,
  page: (kind: ReceiptKind, id: string) => ['receipt-page', kind, id] as const,
  pdf: (kind: ReceiptKind, id: string) => ['receipt-page', kind, id, 'pdf'] as const,
};
