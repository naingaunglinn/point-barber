import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type ProductSaleCreate,
  SaleStatus,
  type WarningDto,
  businessDateOf,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { DayLock } from '../../cash-closing/index.js';
import { ProductCatalog, type SellableProduct } from '../../inventory/index.js';
import { Audit, Idempotency } from '../../platform/index.js';
import type { SaleRow } from '../repositories/sales.repository.js';
import { Sales } from './sales.js';

// The product-only sale (P4.SAL.03 create · P4.SAL.11 cancel — add-product-lines design D4 / D6 / D8): an
// OPEN sale with no visit, sold at the counter. Every method runs in one transaction; a refusal is thrown
// inside it, so a refused create leaves no sale.

/** The audit actions of the two endpoints (their @Audited lists name the same constants). */
export const SALE_CREATE = 'sale.create';
export const SALE_CANCEL = 'sale.cancel';

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';

@Injectable()
export class ProductSales {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly idempotency: Idempotency,
    private readonly dayLock: DayLock,
    private readonly products: ProductCatalog,
    private readonly sales: Sales,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /**
   * P4.SAL.03. Idempotency (the key's try-lock, outside the lock order) → the shared day lock of (branch,
   * today) → the sale row → each product `FOR SHARE` in id order → every item sellable (else 422
   * `product_not_sellable` and nothing is kept) → the lines in the order sent → totals. A replay of the key
   * by the same creator for the same branch answers the stored sale (`replayed`); another branch → 422
   * `idempotency_mismatch`. The items are not compared (reading 10).
   */
  async create(
    actor: Actor,
    body: ProductSaleCreate,
    key: string,
  ): Promise<{ replayed: boolean; sale_id: string; warnings: WarningDto[] }> {
    const items = body.items ?? [];
    let warnings: WarningDto[] = [];
    const { replayed, row } = await this.runner.run((tx) =>
      this.idempotency.run(tx, {
        key,
        find: async () => {
          const sale = await this.sales.findProductOnlyByKey(tx, key);
          return sale === null ? null : { sale, creator: await this.sales.creatorOf(tx, sale.id) };
        },
        same: ({ sale, creator }) => creator === actor.user_id && sale.branch_id === body.branch_id,
        create: async () => {
          const now = this.clock.now();
          await this.dayLock.assertOpen(tx, body.branch_id, businessDateOf(now));
          const sale = await this.sales.createOpenProductOnly(tx, body.branch_id, key);
          const locked = new Map<string, SellableProduct | null>();
          for (const id of [...new Set(items.map((item) => item.product_id))].sort())
            locked.set(id, await this.products.lockShared(tx, id));
          for (const item of items) {
            const product = locked.get(item.product_id);
            if (product?.sellable !== true)
              throw new ProblemException(ErrorCode.PRODUCT_NOT_SELLABLE, 422);
            await this.sales.writeProductLine(tx, sale, product, item.quantity);
          }
          await this.sales.recomputeTotals(tx, sale.id);
          for (const id of locked.keys())
            warnings = [...warnings, ...(await this.sales.stockWarnings(tx, sale, id))];
          await this.audit.emit({
            action: SALE_CREATE,
            entity_type: 'sales',
            entity_id: sale.id,
            branch_id: sale.branch_id,
            after: {
              kind: 'product_only',
              items: items.map((item) => ({
                product_id: item.product_id,
                quantity: item.quantity,
              })),
            },
            actor_user_id: actor.user_id,
          });
          return { sale, creator: actor.user_id };
        },
      }),
    );
    return { replayed, sale_id: row.sale.id, warnings: replayed ? [] : warnings };
  }

  /**
   * P4.SAL.11 (owner PL1 = A). The sale `FOR UPDATE` → its payments `FOR UPDATE` — no day lock, no money
   * moves (as INCOMPLETE, P4-RULE-11). CANCELLED → 200 with nothing written · FINISHED → 409 · a visit →
   * 422 `use_visit_incomplete` · a payment that is not voided → 422 `payments_exist`. The row and its
   * lines stay; no stock moves and no receipt number is taken.
   */
  cancel(actor: Actor, saleId: string, reason: string): Promise<{ sale_id: string }> {
    if (blank(reason)) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    return this.runner.run(async (tx) => {
      const sale: SaleRow = await this.sales.lockForUpdate(tx, saleId);
      if (sale.status === SaleStatus.CANCELLED) {
        this.audit.skip();
        return { sale_id: sale.id };
      }
      if (sale.status === SaleStatus.FINISHED)
        throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, {
          context: { status: sale.status },
        });
      if (sale.visit_id !== null) throw new ProblemException(ErrorCode.USE_VISIT_INCOMPLETE, 422);
      if ((await this.sales.lockPayments(tx, sale.id)) > 0)
        throw new ProblemException(ErrorCode.PAYMENTS_EXIST, 422);
      await this.sales.cancelForVisit(tx, sale.id, this.clock.now());
      await this.audit.emit({
        action: SALE_CANCEL,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        reason: reason.trim(),
        actor_user_id: actor.user_id,
      });
      return { sale_id: sale.id };
    });
  }
}
