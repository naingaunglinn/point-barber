import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type IdsOrder,
  type ProductCategory,
  type ProductCategoryCreate,
  ProductCategoryStatus,
  type ProductCategoryUpdate,
  toMmtIso,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import {
  assertFresh,
  assertNoZawgyi,
  assertSameIdSet,
  changedMembers,
} from '../catalogue-rules.js';
import {
  type ProductCategoryRow,
  ProductCategoriesRepository,
} from '../repositories/product-categories.repository.js';
import { toProductCategory } from './product-category-mapper.js';

// P6.CAT.02 – 06 — the company-master writes of the product categories (add-product-catalogue design D1 /
// D4 / D7 / D8 / D9). Each runs inside the caller's TransactionRunner.run; the category row is the only
// row lock taken first and every check runs after it (CG-DB-06). Each committed write leaves one audit row
// with branch_id NULL — a company master (P6-RULE-15 · API-AUD-01).

export const PRODUCT_CATEGORY_CREATE = 'product_category.create';
export const PRODUCT_CATEGORY_UPDATE = 'product_category.update';
export const PRODUCT_CATEGORY_ARCHIVE = 'product_category.archive';
export const PRODUCT_CATEGORY_RESTORE = 'product_category.restore';
export const PRODUCT_CATEGORY_REORDER = 'product_category.reorder';
const ENTITY = 'product_categories';

/** The members a PATCH may change (P6.CAT.03). */
const EDITABLE = ['name_mm', 'name_en', 'status'] as const;

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const alreadyExists = () => new ProblemException(ErrorCode.ALREADY_EXISTS, 409);

/** The stored members — the `after_data` of a create (design D9). */
const storedMembers = (row: ProductCategoryRow) => ({
  name_mm: row.name_mm,
  name_en: row.name_en,
  sort_order: row.sort_order,
  status: row.status,
});

@Injectable()
export class ProductCategoryWrites {
  constructor(
    private readonly repository: ProductCategoriesRepository,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P6.CAT.02 — an ACTIVE category placed last unless a `sort_order` is sent (PC1 · design D7): Zawgyi
   * first, then the trimmed name checked (409 `already_exists`; the index `product_categories_name_active`
   * decides a race).
   */
  async create(tx: Tx, body: ProductCategoryCreate): Promise<ProductCategory> {
    assertNoZawgyi({ name_mm: body.name_mm, name_en: body.name_en });
    const companyId = await this.company.id(tx);
    if (await this.repository.nameTaken(tx, companyId, body.name_mm)) throw alreadyExists();
    const now = this.clock.now();
    const id = uuidV7(now.getTime());
    await this.repository.insert(tx, {
      id,
      company_id: companyId,
      name_mm: body.name_mm,
      name_en: body.name_en ?? null,
      sort_order: body.sort_order ?? (await this.repository.nextSortOrder(tx, companyId)),
      at: now,
    });
    const row = await this.read(tx, companyId, id);
    await this.audit.emit({
      action: PRODUCT_CATEGORY_CREATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: null,
      after: storedMembers(row),
    });
    return toProductCategory(row);
  }

  /**
   * P6.CAT.03 — the row under its lock: unknown or archived → 404, Zawgyi → 400, a stale
   * `expected_updated_at` → 409 `conflict` (to the millisecond — API-IDEM-04), a name taken → 409
   * `already_exists`, then only the changed members, or nothing and no audit row (design D4 · D8 · D9).
   */
  async update(tx: Tx, id: string, body: ProductCategoryUpdate): Promise<ProductCategory> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at !== null) throw notFound();
    const { expected_updated_at: expected, ...members } = body;
    assertNoZawgyi({ name_mm: members.name_mm, name_en: members.name_en });
    assertFresh(stored.updated_at, expected);
    const { before, after } = changedMembers(stored, members, EDITABLE);
    if (Object.keys(after).length === 0) {
      this.audit.skip();
      return toProductCategory(await this.read(tx, companyId, id));
    }
    if (
      'name_mm' in after &&
      members.name_mm !== undefined &&
      (await this.repository.nameTaken(tx, companyId, members.name_mm, id))
    ) {
      throw alreadyExists();
    }
    await this.repository.updateMembers(tx, id, members, this.clock.now());
    await this.audit.emit({
      action: PRODUCT_CATEGORY_UPDATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before,
      after,
    });
    return toProductCategory(await this.read(tx, companyId, id));
  }

  /**
   * P6.CAT.04 — refused while any of its products is not archived (409 `category_in_use { count }` —
   * INACTIVE ones included); a repeat answers 200 unchanged with no second audit row (design D4 · D9).
   */
  async archive(tx: Tx, id: string): Promise<ProductCategory> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at !== null) {
      this.audit.skip();
      return toProductCategory(await this.read(tx, companyId, id));
    }
    const count = await this.repository.liveProductCount(tx, id);
    if (count > 0)
      throw new ProblemException(ErrorCode.CATEGORY_IN_USE, 409, { context: { count } });
    const now = this.clock.now();
    await this.repository.setArchivedAt(tx, id, now, now);
    await this.audit.emit({
      action: PRODUCT_CATEGORY_ARCHIVE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: null },
      after: { archived_at: toMmtIso(now) },
    });
    return toProductCategory(await this.read(tx, companyId, id));
  }

  /**
   * P6.CAT.05 — `archived_at` null, the stored status kept; 409 `already_exists` when a non-archived
   * category now holds the name; a category that is not archived answers 200 unchanged, no audit row.
   */
  async restore(tx: Tx, id: string): Promise<ProductCategory> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at === null) {
      this.audit.skip();
      return toProductCategory(await this.read(tx, companyId, id));
    }
    if (await this.repository.nameTaken(tx, companyId, stored.name_mm, id)) throw alreadyExists();
    const now = this.clock.now();
    await this.repository.setArchivedAt(tx, id, null, now);
    await this.audit.emit({
      action: PRODUCT_CATEGORY_RESTORE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: toMmtIso(stored.archived_at) },
      after: { archived_at: null },
    });
    return toProductCategory(await this.read(tx, companyId, id));
  }

  /**
   * P6.CAT.06 — `ids` must be every non-archived category exactly once, ACTIVE and INACTIVE (else 400
   * `validation` on `ids`, nothing written); then `sort_order` = 1 … n, and an order already stored
   * writes nothing (design D4 · D7 · D8).
   */
  async reorder(tx: Tx, body: IdsOrder): Promise<ProductCategory[]> {
    const companyId = await this.company.id(tx);
    const locked = await this.repository.lockActive(tx, companyId);
    assertSameIdSet(body.ids, new Set(locked.map((row) => row.id)));
    const stored = new Map(locked.map((row) => [row.id, row]));
    const moved = body.ids.filter((id, index) => stored.get(id)?.sort_order !== index + 1);
    if (moved.length === 0) {
      this.audit.skip();
    } else {
      const now = this.clock.now();
      for (const [index, id] of body.ids.entries()) {
        if (stored.get(id)?.sort_order !== index + 1) {
          await this.repository.updateMembers(tx, id, { sort_order: index + 1 }, now);
        }
      }
      await this.audit.emit({
        action: PRODUCT_CATEGORY_REORDER,
        entity_type: ENTITY,
        entity_id: null,
        branch_id: null,
        before: { ids: locked.map((row) => row.id) },
        after: { ids: body.ids },
      });
    }
    const rows = await this.repository.list(tx, companyId, {
      statuses: [ProductCategoryStatus.INACTIVE, ProductCategoryStatus.ACTIVE],
      includeArchived: false,
    });
    return rows.map(toProductCategory);
  }

  /** The row locked FOR UPDATE first (design D4); 404 for an id that is no category of the company. */
  private async lock(tx: Tx, companyId: string, id: string) {
    const row = isUuid(id) ? await this.repository.lockById(tx, companyId, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /** The row with its count, read after a write inside the same transaction. */
  private async read(tx: Tx, companyId: string, id: string): Promise<ProductCategoryRow> {
    const row = await this.repository.find(tx, companyId, id);
    if (row === null) throw new Error(`product category ${id} vanished inside its transaction`);
    return row;
  }
}
