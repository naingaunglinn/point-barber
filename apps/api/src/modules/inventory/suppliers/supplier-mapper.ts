import { type Supplier, SupplierStatus, toMmtIso, toMmtIsoMillis } from '@point/shared';

import type { SupplierRow } from '../repositories/suppliers.repository.js';

// The one mapper of the OpenAPI `Supplier` (CG-API-04 · API-DATA-03 · design D5). Every member named, so a
// new column never leaks (`company_id` stays out); instants with their offset, `updated_at` with its
// milliseconds — the value a client echoes as `expected_updated_at` (design D4).
export function toSupplier(row: SupplierRow): Supplier {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    address: row.address,
    notes: row.notes,
    status: row.status === SupplierStatus.ACTIVE ? SupplierStatus.ACTIVE : SupplierStatus.INACTIVE,
    archived_at: row.archived_at === null ? null : toMmtIso(row.archived_at),
    created_at: toMmtIso(row.created_at),
    updated_at: toMmtIsoMillis(row.updated_at),
  };
}
