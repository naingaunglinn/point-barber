import { Injectable } from '@nestjs/common';
import { ErrorCode, type Supplier, type SupplierList, type SupplierListQuery } from '@point/shared';

import { decodeCursor, encodeCursor } from '../../../common/http/cursor.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { CurrentCompany } from '../../people/index.js';
import {
  type SupplierListFilter,
  SuppliersRepository,
} from '../repositories/suppliers.repository.js';
import { toSupplier } from './supplier-mapper.js';

/** What a read needs of a database handle: the caller's transaction or the read client. */
type Db = Parameters<SuppliersRepository['list']>[0];

// P6.SUP.01 and P6.SUP.04 (add-product-catalogue design D5): the suppliers list and one supplier. The guard
// has decided who may read (`@CanView('supplier')` — any code of the module at any scope, P6-RULE-01): a
// branch-scope holder reads the same company rows.
@Injectable()
export class SupplierReads {
  constructor(
    private readonly repository: SuppliersRepository,
    private readonly company: CurrentCompany,
  ) {}

  /** A page ordered by `name`, `id` with `next_cursor` and the filtered `total` (PC7 ★ — `q` on name, phone). */
  async list(db: Db, query: SupplierListQuery): Promise<SupplierList> {
    const companyId = await this.company.id();
    const filter: SupplierListFilter = {
      statuses: query.status,
      includeArchived: query.include_archived,
      ...(query.q === undefined ? {} : { q: query.q }),
      ...(query.cursor === undefined ? {} : { after: decodeCursor(query.cursor) }),
      take: query.limit + 1,
    };
    const [rows, total] = await Promise.all([
      this.repository.list(db, companyId, filter),
      this.repository.count(db, companyId, filter),
    ]);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      items: page.map(toSupplier),
      next_cursor: rows.length > query.limit && last !== undefined ? encodeCursor(last.id) : null,
      total,
    };
  }

  /** P6.SUP.04 — an archived supplier is returned with its `archived_at`; an unknown id is 404. */
  async get(db: Db, id: string): Promise<Supplier> {
    const row = isUuid(id) ? await this.repository.find(db, await this.company.id(), id) : null;
    if (row === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return toSupplier(row);
  }
}
