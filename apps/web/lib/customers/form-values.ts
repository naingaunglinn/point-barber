import { z } from 'zod';

import {
  type CustomerCreateBody,
  type CustomerDto,
  type CustomerUpdateBody,
  catalogueCode,
  customerCreateSchema,
  customerPhoneSchema,
  customerUpdateSchema,
  normalizePhone,
} from '@point/shared';

import { phoneText } from './format';

// add-customer-management — the add form's values and the body they become (P3.CUS.03 · AD-FORM-03 / 04 ·
// design D4 · D11). Every value is the text of its input; the body is checked by the API's own schema, so
// the form shows the messages the API would send, on the same members (`name`, `phone`, `notes`). A blank
// phone is `required` and a number that is no Myanmar or international number is `phone_invalid` before the
// request leaves (AD-FORM-10); the API checks it again. Blank notes are not sent.

export interface CustomerFormValues {
  name: string;
  phone: string;
  notes: string;
}

/** A new customer: every input empty. */
export const emptyCustomerValues = (): CustomerFormValues => ({ name: '', phone: '', notes: '' });

const bodySchema = customerCreateSchema.extend({
  phone: customerPhoneSchema
    .min(1)
    .refine((phone) => normalizePhone(phone) !== 'phone_invalid', catalogueCode('phone_invalid')),
});

/** The body of the values: blank notes are left out (the API stores no empty notes). */
function createBody({ name, phone, notes }: CustomerFormValues): unknown {
  return { name, phone, ...(notes.trim() === '' ? {} : { notes }) };
}

/** The add form's schema: the inputs → the body → the API's schema. */
export const createFormSchema: z.ZodType<CustomerCreateBody, CustomerFormValues> = z
  .custom<CustomerFormValues>()
  .transform((values): unknown => createBody(values))
  .pipe(bodySchema);

// The Edit sheet (P3.CUS.05 · design D11 · D7 — task 4.8): the sheet starts from the stored customer and
// sends only the members that changed, with `expected_updated_at` of the customer the page last read. The
// phone counts as changed only when its E.164 differs, so the same number in another format sends nothing;
// blank notes clear the stored notes (`null`), and an unchanged member is left out.

/** The sheet's starting values: the stored name, the grouped phone and the notes (blank when none). */
export function editValuesOf(
  customer: Pick<CustomerDto, 'name' | 'phone_normalized' | 'notes'>,
): CustomerFormValues {
  return {
    name: customer.name,
    phone: phoneText(customer.phone_normalized),
    notes: customer.notes ?? '',
  };
}

/** The body of the edited values: the changed members of `stored`, and its `updated_at`. */
function updateBody(
  stored: Pick<CustomerDto, 'name' | 'phone_normalized' | 'notes' | 'updated_at'>,
  { name, phone, notes }: CustomerFormValues,
): unknown {
  const storedNotes = stored.notes ?? '';
  return {
    ...(name.trim() === stored.name ? {} : { name }),
    ...(normalizePhone(phone) === stored.phone_normalized ? {} : { phone }),
    ...(notes.trim() === storedNotes ? {} : { notes: notes.trim() === '' ? null : notes }),
    expected_updated_at: stored.updated_at,
  };
}

const changedSchema = customerUpdateSchema.extend({
  phone: customerPhoneSchema
    .min(1)
    .refine((phone) => normalizePhone(phone) !== 'phone_invalid', catalogueCode('phone_invalid'))
    .optional(),
});

/**
 * The Edit sheet's schema: the inputs → the changed members → the API's schema. `stored` is read when the
 * form is submitted, so a Reload after a conflict compares with the customer the page has now.
 */
export function editFormSchema(
  stored: () => Pick<CustomerDto, 'name' | 'phone_normalized' | 'notes' | 'updated_at'>,
): z.ZodType<CustomerUpdateBody, CustomerFormValues> {
  return z
    .custom<CustomerFormValues>()
    .transform((values): unknown => updateBody(stored(), values))
    .pipe(changedSchema);
}
