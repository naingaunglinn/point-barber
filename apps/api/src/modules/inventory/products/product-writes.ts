import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Product,
  type ProductCreate,
  ProductStatus,
  type ProductUpdate,
  PRICE_RULE_FIELD,
  checkPriceRule,
  mergeSellPrice,
  moneyFromWire,
  toMmtIso,
} from '@point/shared';

import { AccessContext } from '../../../common/access/access-context.js';
import type { Scope } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid, uuidV7 } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import { Audit } from '../../platform/index.js';
import { assertFresh, assertNoZawgyi, changedMembers } from '../catalogue-rules.js';
import {
  type ProductRow,
  type ProductWrite,
  ProductsRepository,
} from '../repositories/products.repository.js';
import { ProductArchiveGuard } from './product-archive-guard.js';
import { priceOnWire } from './product-mapper.js';
import { ProductReads } from './product-reads.js';

// P6.PRD.03 and P6.PRD.05 – 07 — the company-master writes of the products (add-product-catalogue design
// D1 / D4 / D6 / D8 / D9). Each runs inside the caller's TransactionRunner.run; the product row is the
// first lock and every check runs after it (CG-DB-06). Each committed write leaves one audit row with
// branch_id NULL — a company master (P6-RULE-15 · API-AUD-01). The price travels as a JSON integer in the
// audit data (`before` / `after`) and as a bigint into the column.

export const PRODUCT_CREATE = 'product.create';
export const PRODUCT_UPDATE = 'product.update';
export const PRODUCT_ARCHIVE = 'product.archive';
export const PRODUCT_RESTORE = 'product.restore';
const ENTITY = 'products';

/** The members a PATCH may change (P6.PRD.05). */
const EDITABLE = [
  'category_id',
  'name_mm',
  'name_en',
  'sku',
  'is_sellable',
  'sell_price_amount',
  'default_low_stock_threshold',
  'status',
] as const;

/** Every branch of the company: what a company-scope caller reads. */
const COMPANY_SCOPE: Scope = { all: true, branchIds: new Set() };

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const alreadyExists = () => new ProblemException(ErrorCode.ALREADY_EXISTS, 409);
const categoryInactive = () => new ProblemException(ErrorCode.CATEGORY_INACTIVE, 422);

/** The stored members with the price as the wire carries it — compared and audited as one shape. */
const storedMembers = (row: ProductRow) => ({
  category_id: row.category_id,
  name_mm: row.name_mm,
  name_en: row.name_en,
  sku: row.sku,
  is_sellable: row.is_sellable,
  sell_price_amount: priceOnWire(row.sell_price_amount),
  default_low_stock_threshold: row.default_low_stock_threshold,
  status: row.status,
});

@Injectable()
export class ProductWrites {
  constructor(
    private readonly repository: ProductsRepository,
    private readonly reads: ProductReads,
    private readonly guard: ProductArchiveGuard,
    private readonly company: CurrentCompany,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P6.PRD.03 — an ACTIVE product: Zawgyi first, then the category (FOR SHARE: unknown, INACTIVE or archived
   * is 422 `category_inactive`), then the name and the SKU (409 `already_exists`; the indexes decide a race).
   * The body already met the price rule (the schema); an empty SKU or English name is stored as null.
   */
  async create(tx: Tx, body: ProductCreate): Promise<Product> {
    assertNoZawgyi({ name_mm: body.name_mm, name_en: body.name_en });
    const companyId = await this.company.id(tx);
    await this.assertCategoryUsable(tx, companyId, body.category_id);
    const sku = body.sku ?? null;
    if (await this.repository.nameTaken(tx, companyId, body.name_mm)) throw alreadyExists();
    if (sku !== null && (await this.repository.skuTaken(tx, companyId, sku))) throw alreadyExists();
    const now = this.clock.now();
    const id = uuidV7(now.getTime());
    await this.repository.insert(tx, {
      id,
      company_id: companyId,
      category_id: body.category_id,
      name_mm: body.name_mm,
      name_en: body.name_en ?? null,
      sku,
      is_sellable: body.is_sellable,
      sell_price_amount:
        body.sell_price_amount === null || body.sell_price_amount === undefined
          ? null
          : moneyFromWire(body.sell_price_amount),
      default_low_stock_threshold: body.default_low_stock_threshold ?? null,
      at: now,
    });
    const row = await this.read(tx, companyId, id);
    await this.audit.emit({
      action: PRODUCT_CREATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: null,
      after: storedMembers(row),
    });
    return this.view(tx, row.id);
  }

  /**
   * P6.PRD.05 — the row under its lock: unknown or archived → 404, Zawgyi → 400, a stale
   * `expected_updated_at` → 409 `conflict`; the price rule on the merged row (400 on `sell_price_amount`);
   * a changed `category_id` → category check (422); then only the changed members, or nothing and no audit
   * row. A price change touches no sale line (no code path reads `sale_items` — design Risks).
   */
  async update(tx: Tx, id: string, body: ProductUpdate): Promise<Product> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at !== null) throw notFound();
    const { expected_updated_at: expected, ...members } = body;
    assertNoZawgyi({ name_mm: members.name_mm, name_en: members.name_en });
    assertFresh(stored.updated_at, expected);
    const before = storedMembers(stored);
    const merged = mergeSellPrice(before, members);
    if (!checkPriceRule(merged)) {
      throw new ProblemException(ErrorCode.VALIDATION, 400, {
        errors: [{ field: PRICE_RULE_FIELD, code: 'custom' }],
      });
    }
    const movesCategory =
      members.category_id !== undefined && members.category_id !== stored.category_id;
    if (movesCategory && members.category_id !== undefined) {
      await this.assertCategoryUsable(tx, companyId, members.category_id);
    }
    const write = { ...members, ...merged };
    const changed = changedMembers(before, write, EDITABLE);
    if (Object.keys(changed.after).length === 0) {
      this.audit.skip();
      return this.view(tx, id);
    }
    if (
      members.name_mm !== undefined &&
      members.name_mm !== stored.name_mm &&
      (await this.repository.nameTaken(tx, companyId, members.name_mm, id))
    ) {
      throw alreadyExists();
    }
    if (
      members.sku !== undefined &&
      members.sku !== null &&
      members.sku !== stored.sku &&
      (await this.repository.skuTaken(tx, companyId, members.sku, id))
    ) {
      throw alreadyExists();
    }
    await this.repository.updateMembers(
      tx,
      id,
      this.columns(members, merged, changed.after),
      this.clock.now(),
    );
    await this.audit.emit({
      action: PRODUCT_UPDATE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: changed.before,
      after: changed.after,
    });
    return this.view(tx, id);
  }

  /**
   * P6.PRD.06 — the product locked first, then its level rows (the guard): stock or transit → 409
   * `product_has_stock`, an open document → 409 `product_in_open_documents`, otherwise `archived_at`. A
   * repeat answers 200 with the row as it is and no second audit row, before the guard runs.
   */
  async archive(tx: Tx, id: string): Promise<Product> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at !== null) {
      this.audit.skip();
      return this.view(tx, stored.id);
    }
    const refusal = await this.guard.check(tx, id);
    if (refusal !== null) {
      throw new ProblemException(refusal.code, 409, { context: refusal.context });
    }
    const now = this.clock.now();
    await this.repository.setArchivedAt(tx, id, now, now);
    await this.audit.emit({
      action: PRODUCT_ARCHIVE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: null },
      after: { archived_at: toMmtIso(now) },
    });
    return this.view(tx, id);
  }

  /**
   * P6.PRD.07 — `archived_at` null, the stored status kept. A product that is not archived answers 200
   * unchanged, no audit row. A name or SKU a non-archived product now holds → 409 `already_exists`, and
   * only then the category (FOR SHARE, taken with the row; PC6): INACTIVE, archived → 422.
   */
  async restore(tx: Tx, id: string): Promise<Product> {
    const companyId = await this.company.id(tx);
    const stored = await this.lock(tx, companyId, id);
    if (stored.archived_at === null) {
      this.audit.skip();
      return this.view(tx, stored.id);
    }
    const category = await this.repository.shareCategory(tx, companyId, stored.category_id);
    if (await this.repository.nameTaken(tx, companyId, stored.name_mm, id)) throw alreadyExists();
    if (stored.sku !== null && (await this.repository.skuTaken(tx, companyId, stored.sku, id))) {
      throw alreadyExists();
    }
    if (
      category === null ||
      category.status !== ProductStatus.ACTIVE ||
      category.archived_at !== null
    ) {
      throw categoryInactive();
    }
    const now = this.clock.now();
    await this.repository.setArchivedAt(tx, id, null, now);
    await this.audit.emit({
      action: PRODUCT_RESTORE,
      entity_type: ENTITY,
      entity_id: id,
      branch_id: null,
      before: { archived_at: toMmtIso(stored.archived_at) },
      after: { archived_at: null },
    });
    return this.view(tx, id);
  }

  /** The members to write: only the changed ones, the price as a bigint. */
  private columns(
    members: Omit<ProductUpdate, 'expected_updated_at'>,
    merged: { readonly is_sellable: boolean; readonly sell_price_amount: number | null },
    changed: Readonly<Record<string, unknown>>,
  ): ProductWrite {
    const has = (member: (typeof EDITABLE)[number]): boolean => member in changed;
    return {
      ...(has('category_id') && members.category_id !== undefined
        ? { category_id: members.category_id }
        : {}),
      ...(has('name_mm') && members.name_mm !== undefined ? { name_mm: members.name_mm } : {}),
      ...(has('name_en') ? { name_en: members.name_en ?? null } : {}),
      ...(has('sku') ? { sku: members.sku ?? null } : {}),
      ...(has('is_sellable') ? { is_sellable: merged.is_sellable } : {}),
      ...(has('sell_price_amount')
        ? {
            sell_price_amount:
              merged.sell_price_amount === null ? null : moneyFromWire(merged.sell_price_amount),
          }
        : {}),
      ...(has('default_low_stock_threshold')
        ? { default_low_stock_threshold: members.default_low_stock_threshold ?? null }
        : {}),
      ...(has('status') && members.status !== undefined ? { status: members.status } : {}),
    };
  }

  /** 422 `category_inactive` unless the company's category is ACTIVE and not archived (PC6 — locked FOR SHARE). */
  private async assertCategoryUsable(tx: Tx, companyId: string, categoryId: string): Promise<void> {
    const category = await this.repository.shareCategory(tx, companyId, categoryId);
    if (
      category === null ||
      category.status !== ProductStatus.ACTIVE ||
      category.archived_at !== null
    ) {
      throw categoryInactive();
    }
  }

  /** The row locked FOR UPDATE first (design D4); 404 for an id that is no product of the company. */
  private async lock(tx: Tx, companyId: string, id: string): Promise<ProductRow> {
    const row = isUuid(id) ? await this.repository.lockById(tx, companyId, id) : null;
    if (row === null) throw notFound();
    return row;
  }

  /** The row read after a write inside the same transaction. */
  private async read(tx: Tx, companyId: string, id: string): Promise<ProductRow> {
    const row = await this.repository.find(tx, companyId, id);
    if (row === null) throw new Error(`product ${id} vanished inside its transaction`);
    return row;
  }

  /**
   * The answer of a write: the full `Product` as `GET /v1/products/{id}` gives it at company scope — every
   * write route needs its code at company scope (design D2), so the caller reads every branch.
   */
  private view(tx: Tx, id: string): Promise<Product> {
    return this.reads.get(tx, id, COMPANY_SCOPE, AccessContext.viewScope('purchase'));
  }
}
