import { z } from 'zod';

import {
  CATALOGUE_CODE_PREFIX,
  ClientMessageCode,
  type Instant,
  LocationType,
  bookingCreateSchema,
  businessDateOf,
  type BookingCreate,
} from '@point/shared';

// add-staff-booking — the drawer's values and the body they become (P3.BKG.04 · AD-BKG-01 · AD-FORM-03 / 04 ·
// design D4 · D12). Every value is its input's text or choice; the body is checked by the API's own schema
// (`bookingCreateSchema`), so the form shows the messages the API would send on the same members. The
// branch (the context of the page) and the manage token are the drawer's, not a field.

/** `location_type` as the Shop / Home control's choice. */
export const PLACE = {
  SHOP: String(LocationType.BRANCH),
  HOME: String(LocationType.HOME),
} as const;
export type Place = (typeof PLACE)[keyof typeof PLACE];

export interface BookingFormItem {
  service_id: string;
  /** '' = a simple service (no variant). */
  service_variant_id: string;
}

export interface BookingFormValues {
  phone: string;
  customer_name: string;
  place: Place;
  home_address: string;
  home_address_note: string;
  /** '' = not chosen. */
  employee_id: string;
  items: BookingFormItem[];
  /** The business date (`2026-10-05`) of the chosen day. */
  date: string;
  /** The chosen start (an instant with the Yangon offset); '' = not chosen. */
  starts_at: string;
}

export function emptyBookingValues(
  today: string,
  employeeId = '',
  startsAt = '',
): BookingFormValues {
  return {
    phone: '',
    customer_name: '',
    place: PLACE.SHOP,
    home_address: '',
    home_address_note: '',
    employee_id: employeeId,
    items: [],
    // A prefilled start names its own day.
    date: startsAt === '' ? today : businessDateOf(startsAt as Instant),
    starts_at: startsAt,
  };
}

const blank = (text: string) => text.trim() === '';

/** A shape-valid token for the form's own check; the drawer puts the real one in before it sends. */
export const FORM_CHECK_TOKEN = 'A'.repeat(43);

/**
 * The create body of the values. A missing choice leaves its member out, so the schema asks for it; a Shop
 * booking carries no address member (the schema refuses one), a Home booking carries the typed address and
 * the note (a blank note is not sent).
 */
export function createBody(
  values: BookingFormValues,
  branchId: string,
  token: string,
  expectedTotal: number | null,
): Record<string, unknown> {
  const home = values.place === PLACE.HOME;
  return {
    manage_token: token,
    branch_id: branchId,
    location_type: Number(values.place),
    ...(home ? { home_address: values.home_address } : {}),
    ...(home && !blank(values.home_address_note)
      ? { home_address_note: values.home_address_note }
      : {}),
    ...(blank(values.employee_id) ? {} : { booked_employee_id: values.employee_id }),
    ...(blank(values.starts_at) ? {} : { starts_at: values.starts_at }),
    items: values.items.map((item) => ({
      service_id: item.service_id,
      ...(blank(item.service_variant_id) ? {} : { service_variant_id: item.service_variant_id }),
    })),
    phone: values.phone,
    customer_name: values.customer_name,
    ...(expectedTotal === null ? {} : { expected_total_amount: expectedTotal }),
  };
}

const required = (path: (string | number)[]) => ({
  code: 'custom' as const,
  message: `${CATALOGUE_CODE_PREFIX}${ClientMessageCode.REQUIRED}`,
  path,
  input: undefined,
});

/**
 * The drawer's schema: the values → the body → `bookingCreateSchema`, then the members the schema lets
 * through blank (a phone, a name, the items, a Home address) read as "required" (AD-FORM-02).
 */
export function bookingFormSchema(branchId: string): z.ZodType<BookingCreate, BookingFormValues> {
  return z
    .custom<BookingFormValues>()
    .check((ctx) => {
      const values = ctx.value;
      if (blank(values.phone)) ctx.issues.push({ ...required(['phone']), input: values.phone });
      if (blank(values.customer_name)) {
        ctx.issues.push({ ...required(['customer_name']), input: values.customer_name });
      }
      if (values.items.length === 0) ctx.issues.push({ ...required(['items']), input: undefined });
      if (values.place === PLACE.HOME && blank(values.home_address)) {
        ctx.issues.push({ ...required(['home_address']), input: values.home_address });
      }
    })
    .transform((values): unknown => createBody(values, branchId, FORM_CHECK_TOKEN, null))
    .pipe(bookingCreateSchema);
}

/**
 * The form field of a field the API names (API-ERR-03): the items' members read under the services section,
 * and the barber's id is the form's `employee_id`.
 */
export function formFieldOf(field: string): string {
  if (/^items(?:\[\d+\]|\.\d+)/.test(field)) return 'items';
  return field === 'booked_employee_id' ? 'employee_id' : field;
}
