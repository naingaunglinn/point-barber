import { z } from 'zod';

import {
  type Supplier,
  type SupplierCreate,
  SupplierStatus,
  type SupplierUpdate,
  supplierCreateSchema,
  supplierUpdateSchema,
} from '@point/shared';

// add-product-catalogue — the supplier form's values and the bodies they become (P6.SUP.03 / 05 · AD-FORM-03
// / 04 · design D8 · D11). Every value is its input's text; a blank optional text is left out on create and
// is null on edit, and an edit sends only the changed members and `expected_updated_at` (API-IDEM-04).

export const STATUS = { ACTIVE: '1', INACTIVE: '0' } as const;
type Status = (typeof STATUS)[keyof typeof STATUS];

export interface SupplierFormValues {
  name: string;
  phone: string;
  address: string;
  notes: string;
  status: Status;
}

const TEXTS = ['phone', 'address', 'notes'] as const;

export function emptySupplierValues(): SupplierFormValues {
  return { name: '', phone: '', address: '', notes: '', status: STATUS.ACTIVE };
}

export function supplierValues(supplier: Supplier): SupplierFormValues {
  return {
    name: supplier.name,
    phone: supplier.phone ?? '',
    address: supplier.address ?? '',
    notes: supplier.notes ?? '',
    status: supplier.status === SupplierStatus.ACTIVE ? STATUS.ACTIVE : STATUS.INACTIVE,
  };
}

const blank = (text: string) => text.trim() === '';

export function createBody(values: SupplierFormValues): Record<string, unknown> {
  const body: Record<string, unknown> = { name: values.name };
  for (const member of TEXTS) if (!blank(values[member])) body[member] = values[member];
  return body;
}

export function updateBody(
  values: SupplierFormValues,
  stored: SupplierFormValues,
  expectedUpdatedAt: string,
): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (values.name !== stored.name) body.name = values.name;
  for (const member of TEXTS)
    if (values[member] !== stored[member])
      body[member] = blank(values[member]) ? null : values[member];
  if (values.status !== stored.status) body.status = Number(values.status);
  body.expected_updated_at = expectedUpdatedAt;
  return body;
}

export const createFormSchema: z.ZodType<SupplierCreate, SupplierFormValues> = z
  .custom<SupplierFormValues>()
  .transform((values): unknown => createBody(values))
  .pipe(supplierCreateSchema);

export function updateFormSchema(
  stored: SupplierFormValues,
  expectedUpdatedAt: string,
): z.ZodType<SupplierUpdate, SupplierFormValues> {
  return z
    .custom<SupplierFormValues>()
    .transform((values): unknown => updateBody(values, stored, expectedUpdatedAt))
    .pipe(supplierUpdateSchema);
}
