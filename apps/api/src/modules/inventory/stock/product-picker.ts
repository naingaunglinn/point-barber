import { Injectable } from '@nestjs/common';
import { type ProductPick, type ProductPickerQuery, ProductStatus } from '@point/shared';

import type { ReadScope } from '../../../common/access/read-scope.js';
import { PrismaService } from '../../../common/database/prisma.service.js';
import { priceOnWire } from '../products/product-mapper.js';
import { ProductPickerRepository } from '../repositories/product-picker.repository.js';
import { stockState } from './stock-state.js';

// P6.PRD.02 — the product picker (design D8): one read for every product form. The controller has already
// answered `items: []` for a branch outside the caller's read scope. A row carries its quantity at the branch
// (0 without a row), its state and, for `usage`, whether it is one of the caller's recent products. For
// `sale` a row also carries the company sell price (add-product-lines design D14 · AD-POS-04: "12,000 Ks ·
// 5 in stock"); the other purposes show no price, so their rows carry none.
@Injectable()
export class ProductPicker {
  constructor(
    private readonly rows: ProductPickerRepository,
    private readonly read: PrismaService,
  ) {}

  async list(query: ProductPickerQuery, _scope: ReadScope, userId: string): Promise<ProductPick[]> {
    const rows = await this.rows.list(this.read, {
      branchId: query.branch_id,
      purpose: query.purpose,
      userId,
      ...(query.q === undefined ? {} : { q: query.q }),
      ...(query.category_id === undefined ? {} : { categoryId: query.category_id }),
      limit: query.limit,
    });
    return rows.map((row) => ({
      id: row.id,
      category_id: row.category_id,
      name_mm: row.name_mm,
      name_en: row.name_en,
      sku: row.sku,
      is_sellable: row.is_sellable,
      ...(query.purpose === 'sale'
        ? { sell_price_amount: priceOnWire(row.sell_price_amount) }
        : {}),
      status: row.status === ProductStatus.ACTIVE ? ProductStatus.ACTIVE : ProductStatus.INACTIVE,
      quantity_on_hand: row.quantity_on_hand,
      state: stockState(row.quantity_on_hand, row.effective_threshold),
      recent: row.recent,
    }));
  }
}
