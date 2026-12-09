import { z } from 'zod';

import { type RoleCreateBody, roleCreateSchema } from '@point/shared';

// add-role-permission-matrix — the *New role* dialog's values and the body they become (P1.RL.02 · AD-FORM-03 ·
// design D9): Name (Myanmar, required), Name (English) and Description. The dialog sends an empty permission set — the
// editor sets it. The body is checked by the API's own schema, so the dialog shows the messages the API would send on
// the same members (`too_big` at 100 / 1,000 characters, a blank name as required).

export interface NewRoleValues {
  name_mm: string;
  name_en: string;
  description_mm: string;
}

export const emptyNewRoleValues = (): NewRoleValues => ({
  name_mm: '',
  name_en: '',
  description_mm: '',
});

const blank = (text: string) => text.trim() === '';

/** P1.RL.02: the names and the description (one field, sent as `description_mm`), no permission codes. */
export function newRoleBody(values: NewRoleValues): Record<string, unknown> {
  return {
    name_mm: values.name_mm,
    ...(blank(values.name_en) ? {} : { name_en: values.name_en }),
    ...(blank(values.description_mm) ? {} : { description_mm: values.description_mm }),
    permission_codes: [],
  };
}

/** The dialog's schema: the inputs → the body → `roleCreateSchema`. */
export const newRoleSchema: z.ZodType<RoleCreateBody, NewRoleValues> = z
  .custom<NewRoleValues>()
  .transform((values): unknown => newRoleBody(values))
  .pipe(roleCreateSchema);
