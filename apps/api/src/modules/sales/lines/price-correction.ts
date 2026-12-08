import { SaleItemLineType } from '@point/shared';

// The correction path of a price sent to a FINISHED sale (add-price-override design D2 · owner PO-B = A,
// 18/Nov/2026 · P4-RULE-01 / 12): the new price against the line's `unit_price_amount`. Lower → the customer was
// overcharged, so a `refund`; higher → undercharged, so a `difference_sale` for a SERVICE or TRANSPORT_FEE line;
// a PRODUCT line is never part of a difference sale (an undercharged product is absorbed), so a higher price
// offers no path; an equal price offers none. Money is whole MMK as bigint (D-PLT-04). Pure; no I/O.

export type PriceCorrectionPath = 'difference_sale' | 'refund';

export function correctionPathOfPrice(
  lineType: number,
  newUnitPrice: bigint,
  lineUnitPrice: bigint,
): PriceCorrectionPath | null {
  if (newUnitPrice === lineUnitPrice) return null;
  if (newUnitPrice < lineUnitPrice) return 'refund';
  return lineType === SaleItemLineType.PRODUCT ? null : 'difference_sale';
}
