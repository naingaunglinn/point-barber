import { z } from 'zod';

import {
  type AdjustmentReason,
  type AdjustmentReasonCreate,
  type AdjustmentReasonRename,
  adjustmentReasonCreateSchema,
  adjustmentReasonRenameSchema,
} from '@point/shared';

// add-product-catalogue — the adjustment-reason dialog's values and the bodies they become (P6.RSN.02 / 03 ·
// AD-FORM-03 / 04 / 09 · design D11). Every value is its input's text; the body is checked by the API's own
// schema, so the form shows the messages the API would send on the same members. A rename sends only the
// names whose input changed, and `expected_updated_at` (API-IDEM-04); a cleared English name is null.

export interface AdjustmentReasonFormValues {
  name_mm: string;
  name_en: string;
}

export function emptyReasonValues(): AdjustmentReasonFormValues {
  return { name_mm: '', name_en: '' };
}

/** The inputs of a stored reason. */
export function reasonValues(reason: AdjustmentReason): AdjustmentReasonFormValues {
  return { name_mm: reason.name_mm, name_en: reason.name_en ?? '' };
}

const blank = (text: string) => text.trim() === '';

/** P6.RSN.02: the names; the position is the API's (placed last). */
export function createBody(values: AdjustmentReasonFormValues): Record<string, unknown> {
  return { name_mm: values.name_mm, ...(blank(values.name_en) ? {} : { name_en: values.name_en }) };
}

/** P6.RSN.03: the changed names and `expected_updated_at`. */
export function renameBody(
  values: AdjustmentReasonFormValues,
  stored: AdjustmentReasonFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.name_mm !== stored.name_mm) body.name_mm = values.name_mm;
  if (values.name_en !== stored.name_en)
    body.name_en = blank(values.name_en) ? null : values.name_en;
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

export const createFormSchema: z.ZodType<AdjustmentReasonCreate, AdjustmentReasonFormValues> = z
  .custom<AdjustmentReasonFormValues>()
  .transform((values): unknown => createBody(values))
  .pipe(adjustmentReasonCreateSchema);

export function renameFormSchema(
  stored: AdjustmentReasonFormValues,
  expectedUpdatedAt: string,
): z.ZodType<AdjustmentReasonRename, AdjustmentReasonFormValues> {
  return z
    .custom<AdjustmentReasonFormValues>()
    .transform((values): unknown => renameBody(values, stored, expectedUpdatedAt))
    .pipe(adjustmentReasonRenameSchema);
}
