import type { MovementReference } from '@point/shared';

// Where a movement's reference leads (add-stock-levels-usage design D14): a sale to its receipt, a transfer, a
// count and a purchase to their pages (the pages come with their changes). A refund has no page of its own in
// this change, so it shows its label only.

/** The address of the referenced document, or null when it has no page here. */
export function referenceHref(reference: MovementReference): string | null {
  switch (reference.type) {
    case 'sale':
      return `/sales/${reference.id}`;
    case 'transfer':
      return `/stock/transfers/${reference.id}`;
    case 'count':
      return `/stock/counts/${reference.id}`;
    case 'purchase':
      return `/stock/purchases/${reference.id}`;
    case 'refund':
      return null;
  }
}
