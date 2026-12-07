// The correction path of a refused option change on a FINISHED sale (add-option-services design D8 step 1 ·
// OS-2 · P4-RULE-01): the new combination's price against the line's `unit_price_amount`. Above → the customer
// was undercharged, so a `difference_sale`; below → overcharged, so a `refund`; equal, or no price at the branch
// on that date → no path is offered. Money is whole MMK as bigint (D-PLT-04).

export type OptionCorrectionPath = 'difference_sale' | 'refund';

export function optionCorrectionPath(
  newUnitPrice: bigint | null,
  lineUnitPrice: bigint,
): OptionCorrectionPath | null {
  if (newUnitPrice === null || newUnitPrice === lineUnitPrice) return null;
  return newUnitPrice > lineUnitPrice ? 'difference_sale' : 'refund';
}
