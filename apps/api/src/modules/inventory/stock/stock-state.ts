import { StockState } from '@point/shared';

// The state of a quantity against its effective threshold (add-stock-levels-usage design D6 · P6-RULE-04 ·
// research E6 · D-STK-06 · AD-CMP-06): one function with the stock summary of the product reads.

/** The row's own threshold when set, else the product's default; both null = no threshold. */
export function effectiveThreshold(
  levelThreshold: number | null,
  productDefault: number | null,
): number | null {
  return levelThreshold ?? productDefault;
}

/** At or below the threshold; no threshold is never low. */
export function isLow(quantity: number, threshold: number | null): boolean {
  return threshold !== null && quantity <= threshold;
}

/**
 * `negative` below 0, else `low` at or below the effective threshold (3 at 3 is low, 0 at 0 is low), else
 * `ok` — also when no threshold is set.
 */
export function stockState(quantity: number, threshold: number | null): StockState {
  if (quantity < 0) return StockState.NEGATIVE;
  return isLow(quantity, threshold) ? StockState.LOW : StockState.OK;
}
