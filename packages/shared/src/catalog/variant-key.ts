// The identity of one option combination (add-option-services design D1 · P2-RULE-02). The key is what keeps
// a variant's id and prices when the groups are edited. This file imports nothing, so the fixture seed
// (db/seed/fixtures/110-hair-colour.mjs) loads it directly with Node's type stripping.

/** The separator of `variant_key` (73 characters for two UUIDs — the column holds 500). */
const KEY_SEPARATOR = '|';

const compare = (a: string, b: string): number => {
  if (a < b) return -1;
  return a > b ? 1 : 0;
};

/** `variant_key` — the lowercase value ids in ascending code-unit order, joined by `|` (P2-RULE-02). */
export function variantKey(valueIds: readonly string[]): string {
  return valueIds
    .map((id) => id.toLowerCase())
    .sort(compare)
    .join(KEY_SEPARATOR);
}
