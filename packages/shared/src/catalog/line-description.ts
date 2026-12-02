import { localized } from '../text/localized.js';
import { OPTION_SEPARATOR } from './option-label.js';

// The text a sale line of an option service freezes (add-option-services design D7 · OS-1 · F-P4-11): the
// service and the chosen values joined by " · ", Myanmar for `description_mm`, English with the Myanmar
// name per part for `description_en` (D-DB-04), each cut to the column's 300 characters.

/** `sale_items.description_*` is `varchar(300)`; PostgreSQL counts code points. */
export const LINE_DESCRIPTION_MAX = 300;

interface Named {
  readonly name_mm: string;
  readonly name_en?: string | null;
}

const cut = (text: string): string => Array.from(text).slice(0, LINE_DESCRIPTION_MAX).join('');

/** `Hair colour · Black · Short` / `ဆံပင်ဆေးဆိုး · အနက် · တို` (OS-1). */
export function lineDescription(
  service: Named,
  values: readonly Named[],
): { readonly description_mm: string; readonly description_en: string } {
  const parts = [service, ...values];
  return {
    description_mm: cut(parts.map((part) => part.name_mm).join(OPTION_SEPARATOR)),
    description_en: cut(parts.map((part) => localized(part, 'name', 'en')).join(OPTION_SEPARATOR)),
  };
}
