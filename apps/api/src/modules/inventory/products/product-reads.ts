import { Injectable } from '@nestjs/common';
import {
  BranchStatus,
  ErrorCode,
  type Product,
  type ProductList,
  type ProductListQuery,
} from '@point/shared';

import { type Scope, reaches } from '../../../common/access/grant-set.js';
import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CurrentCompany, PeopleDirectory } from '../../people/index.js';
import { PurchaseCosts } from '../purchases/purchase-costs.js';
import { type ProductListFilter, ProductsRepository } from '../repositories/products.repository.js';
import { StockReadsRepository } from '../repositories/stock-reads.repository.js';
import { toProduct, toProductListItem, summaryOf } from './product-mapper.js';
import { StockSummary } from './stock-summary.js';

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<ProductsRepository['list']>[0];

// P6.PRD.01 and P6.PRD.04 (add-product-catalogue design D5): the products list with the stock of the branch
// asked for, and one product with its stock per branch. The guard has decided who may read (`@CanView('product')`
// — any code of the module at any scope); the stock parts are limited to the branches that grant reaches
// (P6-RULE-01): a branch outside it gives `stock` null and is not an error.
@Injectable()
export class ProductReads {
  constructor(
    private readonly products: ProductsRepository,
    private readonly stockReads: StockReadsRepository,
    private readonly summary: StockSummary,
    private readonly company: CurrentCompany,
    private readonly people: PeopleDirectory,
    private readonly costs: PurchaseCosts,
  ) {}

  async list(db: Db, query: ProductListQuery, scope: Scope): Promise<ProductList> {
    const companyId = await this.company.id();
    const filter: ProductListFilter = {
      statuses: query.status,
      includeArchived: query.include_archived,
      ...(query.q === undefined ? {} : { q: query.q }),
      ...(query.category_id === undefined ? {} : { categoryId: query.category_id }),
      ...(query.sellable === undefined ? {} : { sellable: query.sellable }),
      sort: query.sort,
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    };
    const [rows, total] = await Promise.all([
      this.products.list(db, companyId, filter),
      this.products.count(db, companyId, filter),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    const stock = await this.stockOf(
      db,
      page.map((row) => row.id),
      query.branch_id,
      scope,
    );
    return {
      items: page.map((row) => toProductListItem(row, stock.get(row.id) ?? null)),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total,
    };
  }

  /** The stock of each product at the branch asked for; empty when none was asked for or it is out of scope. */
  private async stockOf(
    db: Db,
    productIds: readonly string[],
    branchId: string | undefined,
    scope: Scope,
  ) {
    if (branchId === undefined || !reaches(scope, branchId)) return new Map();
    const exists = (await this.people.branchSummaries([branchId])).length === 1;
    if (!exists) return new Map();
    const rows = await this.summary.of(db, { product_ids: productIds, branch_ids: [branchId] });
    return new Map(rows.map((row) => [row.product_id, summaryOf(row)]));
  }

  /**
   * P6.PRD.04 — an archived product is returned with its `archived_at`; an unknown id is 404. `purchaseScope` is the
   * caller's `purchase` view scope (null without any `purchase.*` code): `last_unit_cost_amount` is the latest
   * posted purchase cost at those branches (add-purchases D9 · PU8 ★), null for a caller without one.
   */
  async get(db: Db, id: string, scope: Scope, purchaseScope: Scope | null): Promise<Product> {
    const row = isUuid(id) ? await this.products.find(db, await this.company.id(), id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const branches = await this.people.branchSummaries(
      scope.all ? undefined : [...scope.branchIds],
      {
        status: BranchStatus.ACTIVE,
      },
    );
    const branchIds = branches.map((branch) => branch.id);
    const summaries = await this.summary.of(db, { product_ids: [id], branch_ids: branchIds });
    // The transfers the caller may read: every one at company scope, else those touching its branches.
    const reach = scope.all ? null : [...scope.branchIds];
    const inTransit =
      reach !== null && reach.length === 0 ? 0 : await this.stockReads.inTransit(db, id, reach);
    const cost = (await this.costs.forScope(db, [id], purchaseScope))?.get(id) ?? null;
    return toProduct(row, summaries.map(summaryOf), inTransit, cost);
  }
}
