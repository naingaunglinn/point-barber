// A stock quantity as the screens show it (AD-LIST-06 · spec "The Stock levels screen"): the minus sign of a
// negative quantity is the true minus (U+2212), "−1", not a hyphen.
const MINUS = '−';

export function quantityText(quantity: number): string {
  return quantity < 0 ? `${MINUS}${-quantity}` : String(quantity);
}
