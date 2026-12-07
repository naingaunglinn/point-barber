// A stock quantity as the screens show it (AD-LIST-06 · spec "The Stock levels screen"): the minus sign of a
// negative quantity is the true minus (U+2212), "−1", not a hyphen.
const MINUS = '−';

export function quantityText(quantity: number): string {
  return quantity < 0 ? `${MINUS}${-quantity}` : String(quantity);
}

/** A movement's signed quantity ("+5", "−1"): an addition carries its plus (spec "The Movements screen"). */
export function signedQuantityText(quantity: number): string {
  return quantity > 0 ? `+${quantity}` : quantityText(quantity);
}
