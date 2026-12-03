import { z } from 'zod';

import { ErrorCode } from '@point/shared';

// add-product-catalogue — the `context` of the two archive refusals of P6.PRD.06 (API Part 6 §12 · design D6 ·
// D8): `product_has_stock { branches[], in_transit_quantity }` and `product_in_open_documents { purchases,
// transfers, counts, sales }`. The page reads them with these schemas, never with a cast.

export const hasStockContextSchema = z.object({
  branches: z.array(z.object({ branch_id: z.string(), quantity: z.number() })),
  in_transit_quantity: z.number(),
});

export const openDocumentsContextSchema = z.object({
  purchases: z.number(),
  transfers: z.number(),
  counts: z.number(),
  sales: z.number(),
});

export type HasStockContext = z.infer<typeof hasStockContextSchema>;
export type OpenDocumentsContext = z.infer<typeof openDocumentsContextSchema>;

export type ArchiveRefusal =
  | { readonly kind: 'stock'; readonly context: HasStockContext }
  | { readonly kind: 'documents'; readonly context: OpenDocumentsContext };

/** The refusal a problem is, or null for any other answer. */
export function archiveRefusalOf(problem: {
  readonly code: string;
  readonly context?: unknown;
}): ArchiveRefusal | null {
  if (problem.code === ErrorCode.PRODUCT_HAS_STOCK) {
    const parsed = hasStockContextSchema.safeParse(problem.context);
    return parsed.success ? { kind: 'stock', context: parsed.data } : null;
  }
  if (problem.code === ErrorCode.PRODUCT_IN_OPEN_DOCUMENTS) {
    const parsed = openDocumentsContextSchema.safeParse(problem.context);
    return parsed.success ? { kind: 'documents', context: parsed.data } : null;
  }
  return null;
}

/**
 * What is left to move: the quantities of the branches that hold stock plus what is in transit. Only a
 * positive total is a count of pieces to move; with nothing positive the page shows the rows alone.
 */
export function remainingPieces(context: HasStockContext): number {
  return (
    context.branches.reduce((sum, branch) => sum + branch.quantity, 0) + context.in_transit_quantity
  );
}
