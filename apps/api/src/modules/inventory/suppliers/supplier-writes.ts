import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Supplier,
  type SupplierCreate,
  type SupplierUpdate,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { assertFresh, assertNoZawgyi, changedMembers } from '../catalogue-rules.js';
import { type SupplierRow, SuppliersRepository } from '../repositories/suppliers.repository.js';
import { toSupplier } from './supplier-mapper.js';

// P6.SUP.03 and P6.SUP.05 – 07 — the company-master writes of the suppliers (add-product-catalogue design
// D1 / D4 / D8 / D9). Each runs inside the caller's TransactionRunner.run; the supplier row is the only
// row lock taken first and every check runs after it (CG-DB-06). Each committed write leaves one audit row
// with branch_id NULL — a company master (P6-RULE-15 · API-AUD-01).

export const SUPPLIER_CREATE = 'supplier.create';
export const SUPPLIER_UPDATE = 'supplier.update';
export const SUPPLIER_ARCHIVE = 'supplier.archive';
export const SUPPLIER_RESTORE = 'supplier.restore';
const ENTITY = 'suppliers';

/** The members a PATCH may change (P6.SUP.05). */
const EDITABLE = ['name', 'phone', 'address', 'notes', 'status'] as const;

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const alreadyExists = () => new ProblemException(ErrorCode.ALREADY_EXISTS, 409);

/** The stored members — the `after_data` of a create (design D9). */
const storedMembers = (row: SupplierRow) => ({
  name: row.name,
  phone: row.phone,
  address: row.address,
  notes: row.notes,
  status: row.status,
});

@Injectable()
export class SupplierWrites {
  constructor(
    private readonly repository: SuppliersRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P6.SUP.03 — an ACTIVE supplier: Zawgyi first, then the trimmed name checked (409 `already_exists`; the
   * index `suppliers_name_active` decides a race). The phone is stored as typed (P6.SUP.05).
   */
  async create(tx: Tx, body: SupplierCreate): Promise<Supplier> {
    assertNoZawgyi({ name: body.name, address: body.address, notes: body.notes });
    const companyId = await this.company.id(tx);
    if (await this.repository.nameTaken(tx, companyId, body.name)) throw alreadyExists();
    const now = this.clock.now();
    const id = uuidV7(now.getTime());
    await this.repository.insert(tx, {
      id,
      company_id: companyId,
      name: body.name,
      phone: body.phone ?? null,
      address: body.address ?? null,
      notes: body.notes ?? null,
      at: now,
    });
    const row = await this.read(tx, companyId, id);
    await this.audit.emit({
      action: SUPPLIER_CREATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: null,
      after: storedMembers(row),
    });
    return toSupplier(row);
  }

  /**
   * P6.SUP.05 — the row under its lock: unknown or archived → 404, Zawgyi → 400, a stale
   * `expected_updated_at` → 409 `conflict` (to the millisecond — API-IDEM-04), a name taken → 409
   * `already_exists`, then only the changed members, or nothing and no audit row (design D4 · D8 · D9).
   */
  async update(tx: Tx, id: string, body: SupplierUpdate): Promise<Supplier> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at !== null) throw notFound();
    const { expected_updated_at: expected, ...members } = body;
    assertNoZawgyi({ name: members.name, address: members.address, notes: members.notes });
    assertFresh(stored.updated_at, expected);
    const { before, after } = changedMembers(stored, members, EDITABLE);
    if (Object.keys(after).length === 0) {
      this.audit.skip();
      return toSupplier(stored);
    }
    if (
      'name' in after &&
      members.name !== undefined &&
      (await this.repository.nameTaken(tx, companyId, members.name, id))
    ) {
      throw alreadyExists();
    }
    await this.repository.updateMembers(tx, id, members, this.clock.now());
    await this.audit.emit({
      action: SUPPLIER_UPDATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before,
      after,
    });
    return toSupplier(await this.read(tx, companyId, id));
  }

  /**
   * P6.SUP.06 — sets `archived_at`; the purchases that name the supplier keep the reference (nothing is
   * deleted — D-DAT-05); a repeat answers 200 unchanged with no second audit row.
   */
  async archive(tx: Tx, id: string): Promise<Supplier> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at !== null) {
      this.audit.skip();
      return toSupplier(stored);
    }
    const now = this.clock.now();
    await this.repository.setArchivedAt(tx, id, now, now);
    await this.audit.emit({
      action: SUPPLIER_ARCHIVE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: null },
      after: { archived_at: toMmtIso(now) },
    });
    return toSupplier(await this.read(tx, companyId, id));
  }

  /**
   * P6.SUP.07 — `archived_at` null, the stored status kept; 409 `already_exists` when a non-archived supplier
   * now holds the name; a supplier that is not archived answers 200 unchanged, no audit row.
   */
  async restore(tx: Tx, id: string): Promise<Supplier> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at === null) {
      this.audit.skip();
      return toSupplier(stored);
    }
    if (await this.repository.nameTaken(tx, companyId, stored.name, id)) throw alreadyExists();
    const now = this.clock.now();
    await this.repository.setArchivedAt(tx, id, null, now);
    await this.audit.emit({
      action: SUPPLIER_RESTORE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: toMmtIso(stored.archived_at) },
      after: { archived_at: null },
    });
    return toSupplier(await this.read(tx, companyId, id));
  }

  /** The row locked FOR UPDATE first (design D4); 404 for an id that is no supplier of the company. */
  private async lock(tx: Tx, companyId: string, id: string): Promise<SupplierRow> {
    const row = isUuid(id) ? await this.repository.lockById(tx, companyId, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /** The row read after a write inside the same transaction. */
  private async read(tx: Tx, companyId: string, id: string): Promise<SupplierRow> {
    const row = await this.repository.find(tx, companyId, id);
    if (row === null) throw new Error(`supplier ${id} vanished inside its transaction`);
    return row;
  }
}
