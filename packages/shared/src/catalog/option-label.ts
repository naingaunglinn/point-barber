import type { Locale } from '../format/words.js';
import { localized } from '../text/localized.js';

// The text of one option combination (add-option-services design D1 · P2.OPT.03 · D-DB-04).

/** The separator of the option text on a line, a cell and a receipt (AD-RCPT-01). */
export const OPTION_SEPARATOR = ' · ';

/** The names of the chosen values in group order: Myanmar, or English with the Myanmar name per value. */
export function optionLabel(
  values: readonly { readonly name_mm: string; readonly name_en?: string | null }[],
  locale: Locale,
): string {
  return values.map((value) => localized(value, 'name', locale)).join(OPTION_SEPARATOR);
}
