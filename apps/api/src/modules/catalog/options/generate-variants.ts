import { variantKey } from '@point/shared';

// The variants of an options write as pure functions (add-option-services design D1 / D4 steps 4 · P2-RULE-02):
// the Cartesian product of the active values of the active groups, and the diff of its keys against the
// variants the service has — an unchanged `variant_key` keeps its id and its prices.

export interface Combination {
  /** `variantKey(valueIds)`. */
  readonly key: string;
  /** One value id per group, in group order. */
  readonly valueIds: readonly string[];
}

export interface StoredVariant {
  readonly id: string;
  readonly key: string;
}

/** `groups[i]` = the active value ids of group i in order; a group without values gives no combination. */
export function generateVariants(groups: readonly (readonly string[])[]): Combination[] {
  let product: string[][] = groups.length === 0 ? [] : [[]];
  for (const values of groups) {
    product = product.flatMap((prefix) => values.map((value) => [...prefix, value]));
  }
  return product.map((valueIds) => ({ key: variantKey(valueIds), valueIds }));
}

/** What a write does to the variants: keep the equal keys, archive the missing, create the new. */
export function diffVariants(
  current: readonly StoredVariant[],
  target: readonly Combination[],
): { keep: StoredVariant[]; archive: StoredVariant[]; create: Combination[] } {
  const wanted = new Set(target.map((combination) => combination.key));
  const held = new Set(current.map((variant) => variant.key));
  return {
    keep: current.filter((variant) => wanted.has(variant.key)),
    archive: current.filter((variant) => !wanted.has(variant.key)),
    create: target.filter((combination) => !held.has(combination.key)),
  };
}
