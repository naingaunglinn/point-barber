import { z } from 'zod';

import {
  type BranchClosure,
  type ClosureCreateBody,
  type ClosureUpdateBody,
  closureCreateSchema,
  closureUpdateSchema,
} from '@point/shared';

// The closure dialog's values and the bodies they become (P8.WEB.06 / 07 · P8-RULE-12 · AD-FORM-01 / 03 /
// 04 · add-website-management design D6 / D15 · task 7.5). Every value is the text of its input; the body
// is checked by the API's own schema, so the dialog shows the messages the API would send at the same
// members. An edit sends only the changed members and the `updated_at` it loaded (API-IDEM-04).

export interface ClosureFormValues {
  /** `YYYY-MM-DD`, or '' while none is chosen. */
  start_date: string;
  end_date: string;
  notice_mm: string;
  notice_en: string;
}

export const emptyClosureValues = (): ClosureFormValues => ({
  start_date: '',
  end_date: '',
  notice_mm: '',
  notice_en: '',
});

export function closureValues(closure: BranchClosure): ClosureFormValues {
  return {
    start_date: closure.start_date,
    end_date: closure.end_date,
    notice_mm: closure.notice_mm,
    notice_en: closure.notice_en ?? '',
  };
}

const blank = (text: string) => text.trim() === '';

/** P8.WEB.06: the dates and the notices; a blank English notice is left out. */
export function createBody(values: ClosureFormValues, branchId: string): unknown {
  return {
    branch_id: branchId,
    start_date: values.start_date,
    end_date: values.end_date,
    notice_mm: values.notice_mm,
    ...(blank(values.notice_en) ? {} : { notice_en: values.notice_en }),
  };
}

/** P8.WEB.07: the members whose input differs from the stored closure's, and its `updated_at`. */
export function updateBody(
  values: ClosureFormValues,
  stored: ClosureFormValues,
  expectedUpdatedAt: string,
): unknown {
  return {
    ...(values.start_date !== stored.start_date ? { start_date: values.start_date } : {}),
    ...(values.end_date !== stored.end_date ? { end_date: values.end_date } : {}),
    ...(values.notice_mm !== stored.notice_mm ? { notice_mm: values.notice_mm } : {}),
    ...(values.notice_en !== stored.notice_en
      ? { notice_en: blank(values.notice_en) ? null : values.notice_en }
      : {}),
    expected_updated_at: expectedUpdatedAt,
  };
}

export const createFormSchema = (
  branchId: string,
): z.ZodType<ClosureCreateBody, ClosureFormValues> =>
  z
    .custom<ClosureFormValues>()
    .transform((values): unknown => createBody(values, branchId))
    .pipe(closureCreateSchema);

export function updateFormSchema(
  stored: ClosureFormValues,
  expectedUpdatedAt: string,
): z.ZodType<ClosureUpdateBody, ClosureFormValues> {
  return z
    .custom<ClosureFormValues>()
    .transform((values): unknown => updateBody(values, stored, expectedUpdatedAt))
    .pipe(closureUpdateSchema);
}
