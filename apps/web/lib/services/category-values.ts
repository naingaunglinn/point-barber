import { z } from 'zod';

import {
  type CategoryCreateBody,
  type CategoryUpdateBody,
  type ServiceCategoryDto,
  ServiceCategoryStatus,
  categoryCreateSchema,
  categoryUpdateSchema,
} from '@point/shared';

// add-service-catalogue task 7.3 — the category dialog's values and the bodies they become (P2.CAT.02 / 03 ·
// AD-FORM-03 / 04 · design D11): the position is the API's (SC2 ★), an edit sends only the changed members and
// `expected_updated_at` (API-IDEM-04).

export const STATUS = { ACTIVE: '1', INACTIVE: '0' } as const;
type Status = (typeof STATUS)[keyof typeof STATUS];

export interface CategoryFormValues {
  name_mm: string;
  name_en: string;
  status: Status;
}

export function emptyCategoryValues(): CategoryFormValues {
  return { name_mm: '', name_en: '', status: STATUS.ACTIVE };
}

export function categoryValues(category: ServiceCategoryDto): CategoryFormValues {
  return {
    name_mm: category.name_mm,
    name_en: category.name_en ?? '',
    status: category.status === ServiceCategoryStatus.ACTIVE ? STATUS.ACTIVE : STATUS.INACTIVE,
  };
}

const blank = (text: string) => text.trim() === '';

export function createBody(values: CategoryFormValues): Record<string, unknown> {
  return {
    name_mm: values.name_mm,
    ...(blank(values.name_en) ? {} : { name_en: values.name_en }),
  };
}

export function updateBody(
  values: CategoryFormValues,
  stored: CategoryFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.name_mm !== stored.name_mm) body.name_mm = values.name_mm;
  if (values.name_en !== stored.name_en)
    body.name_en = blank(values.name_en) ? null : values.name_en;
  if (values.status !== stored.status) body.status = Number(values.status);
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

export const createFormSchema: z.ZodType<CategoryCreateBody, CategoryFormValues> = z
  .custom<CategoryFormValues>()
  .transform((values): unknown => createBody(values))
  .pipe(categoryCreateSchema);

export function updateFormSchema(
  stored: CategoryFormValues,
  expectedUpdatedAt: string,
): z.ZodType<CategoryUpdateBody, CategoryFormValues> {
  return z
    .custom<CategoryFormValues>()
    .transform((values): unknown => updateBody(values, stored, expectedUpdatedAt))
    .pipe(categoryUpdateSchema);
}
