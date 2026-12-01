import { z } from 'zod';

import { LocationType } from '../constants/status.js';
import { catalogueCode } from './catalogue-code.js';
import { codeOf, wireDate } from './wire.js';

// The option DTOs of add-option-services (design D2 · task 1.3), one per schema of point-sdd
// docs/api/openapi/part2-catalogue-scheduling.yaml v1.6 (API-ERR-03): `OptionsView` (P2.OPT.01 and the
// `options` member of P2.SVC.03), `OptionsSet` (P2.OPT.02), `VariantCell` (P2.OPT.03). Requests are plain
// `z.object`, so an unknown member is stripped (CG-API-03); responses are strict.

/** The bounds of DB Part 2 v1.3 (`service_option_groups` / `service_option_values` names). */
export const OptionLimits = {
  NAME_MAX: 100,
  GROUPS_MAX: 2,
  /**
   * Values per group and combinations per service (★ chosen in review of #123 — the spec names no number): a
   * colour × length grid is a dozen to a few dozen cells, and a write generates, locks and prices every one
   * of them (CG-API-03 · CG-PERF-02).
   */
  VALUES_MAX: 50,
  VARIANTS_MAX: 100,
} as const;

/** `OptionValue` — one value of a group; array order = `sort_order`. */
export const optionValueSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string().max(OptionLimits.NAME_MAX),
  name_en: z.string().max(OptionLimits.NAME_MAX).nullable(),
  sort_order: z.int(),
});

/** `OptionGroup` — a group and its current values in order. */
export const optionGroupSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string().max(OptionLimits.NAME_MAX),
  name_en: z.string().max(OptionLimits.NAME_MAX).nullable(),
  sort_order: z.int(),
  values: z.array(optionValueSchema),
});

/** `Variant` — a generated combination; `value_ids` in group order; `sold_at_branch_ids` (reading 7). */
export const variantSchema = z.strictObject({
  id: z.uuid(),
  value_ids: z.array(z.uuid()),
  variant_key: z.string(),
  sold_at_branch_ids: z.array(z.uuid()),
});

/** `OptionsView` — empty lists for a SIMPLE service (P2.OPT.01 · P2-RULE-11). */
export const optionsViewSchema = z.strictObject({
  groups: z.array(optionGroupSchema).max(OptionLimits.GROUPS_MAX),
  variants: z.array(variantSchema),
});

/** A trimmed text, null or absent when blank after trimming (D-DB-04: `name_en` null shows the Myanmar name). */
const optionalName = z
  .string()
  .trim()
  .max(OptionLimits.NAME_MAX)
  .nullish()
  .transform((value) => (value === '' ? null : value));

const requiredName = z.string().trim().min(1).max(OptionLimits.NAME_MAX);

const limit = catalogueCode('option_groups_limit');

/**
 * `OptionsSet` — replace semantics (P2-RULE-02): with `id` = update, without = create, missing = archive;
 * the position of a group, and of a value in its group, is its `sort_order` (reading 2). 0 groups and 3
 * groups both answer the catalogue code `option_groups_limit` (reading 3); a group without values is a
 * plain `too_small` on `groups[i].values`.
 */
export const optionsSetSchema = z.object({
  groups: z
    .array(
      z.object({
        id: z.uuid().optional(),
        name_mm: requiredName,
        name_en: optionalName,
        values: z
          .array(
            z.object({
              id: z.uuid().optional(),
              name_mm: requiredName,
              name_en: optionalName,
            }),
          )
          .min(1)
          .max(OptionLimits.VALUES_MAX),
      }),
    )
    .min(1, limit)
    .max(OptionLimits.GROUPS_MAX, limit)
    // One id twice in one request is one issue on the list (the pattern of a branch listed twice — #12 D8).
    .check((ctx) => {
      const ids = ctx.value.flatMap((group) => [
        group.id,
        ...group.values.map((value) => value.id),
      ]);
      const named = ids.flatMap((id) => (id === undefined ? [] : [id.toLowerCase()]));
      if (new Set(named).size !== named.length)
        ctx.issues.push({ code: 'custom', message: 'an id is listed twice', input: ctx.value });
      // The product of the value counts is the number of variants the write would generate.
      const combinations = ctx.value.reduce((product, group) => product * group.values.length, 1);
      if (combinations > OptionLimits.VARIANTS_MAX)
        ctx.issues.push({
          code: 'too_big',
          maximum: OptionLimits.VARIANTS_MAX,
          origin: 'number',
          input: combinations,
          message: 'too many combinations',
        });
    }),
});

/** `VariantCell` — one combination at a branch and location (P2.OPT.03, readings 5 and 6). */
export const variantCellSchema = z.strictObject({
  id: z.uuid(),
  value_ids: z.array(z.uuid()),
  label_mm: z.string(),
  label_en: z.string().nullable(),
  price_amount: z.int().nullable(),
  duration_minutes: z.int().nullable(),
  sold: z.boolean(),
});

/** P2.OPT.03 query — `branch_id` is required (400 without); `location_type` 1; `as_of` today. */
export const variantsQuerySchema = z.object({
  branch_id: z.uuid(),
  location_type: z.coerce.number().pipe(codeOf(LocationType)).default(LocationType.BRANCH),
  as_of: wireDate.optional(),
});

export type OptionValueDto = z.infer<typeof optionValueSchema>;
export type OptionGroupDto = z.infer<typeof optionGroupSchema>;
export type VariantDto = z.infer<typeof variantSchema>;
export type OptionsViewDto = z.infer<typeof optionsViewSchema>;
export type OptionsSetBody = z.infer<typeof optionsSetSchema>;
export type VariantCellDto = z.infer<typeof variantCellSchema>;
export type VariantsQuery = z.infer<typeof variantsQuerySchema>;
