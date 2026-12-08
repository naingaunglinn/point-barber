import { Injectable } from '@nestjs/common';
import {
  ErrorCode,
  type Mmk,
  type PriceOverrideRequest,
  type ProductItemCreate,
  type SaleItemCreate,
  SaleItemLineType,
  SaleStatus,
  type SaleLineCreate,
  VisitStatus,
  type WarningDto,
  moneyFromWire,
  moneyToWire,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { type Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { ProductCatalog } from '../../inventory/index.js';
import { Audit } from '../../platform/index.js';
import { SaleEventCollector } from '../events/sale-event-collector.js';
import type { VisitForSale } from '../ports/visits-port.js';
import { VisitsRegistry } from '../ports/visits-registry.js';
import { type OptionCorrectionPath, optionCorrectionPath } from './option-correction.js';
import { correctionPathOfPrice } from './price-correction.js';
import {
  SALE_ITEM_ADD,
  SALE_ITEM_REMOVE,
  SALE_ITEM_UPDATE,
  SALE_PRICE_OVERRIDE,
  Sales,
  assertSaleOpen,
} from './sales.js';

// The line endpoints (P4.SAL.04 add · P4.SAL.06 remove — design D4: lock the sale, check the state,
// read the visit, write, totals). Who may call them is decided by the guard (visit.update or the line
// actors — design D2). A reason is blank when it holds only spaces (API-DATA-11 → 400 reason_required).

const blank = (text: string | null | undefined): boolean => (text ?? '').trim() === '';

@Injectable()
export class SaleLines {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly sales: Sales,
    private readonly audit: Audit,
    private readonly registry: VisitsRegistry,
    private readonly saleEvents: SaleEventCollector,
    private readonly products: ProductCatalog,
  ) {}

  private async visitOf(tx: Tx, visitId: string | null): Promise<VisitForSale> {
    const visit = visitId === null ? null : await this.registry.visits.read(tx, visitId);
    if (visit === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return visit;
  }

  /** P4.SAL.04 — a SERVICE line (visit sales) or a PRODUCT line (any open sale), by `line_type`. */
  add(
    actor: Actor,
    saleId: string,
    body: SaleLineCreate,
  ): Promise<{ sale_id: string; warnings: WarningDto[] }> {
    return body.line_type === SaleItemLineType.PRODUCT
      ? this.addProduct(actor, saleId, body)
      : this.addService(actor, saleId, body);
  }

  /**
   * P4.SAL.04 line type 2 (design D4 / D5): sale `FOR UPDATE` → the product `FOR SHARE` → the sale OPEN
   * (FINISHED answers 409 with no `correction_path` — a product is never a difference sale, owner PL12 = A;
   * CANCELLED the same) → the product sold to customers, ACTIVE and not archived (422 `product_not_sellable`;
   * an unknown id answers the same) → the line, snapshotted → totals → the stock warning. Nothing moves in
   * stock until FINISH.
   */
  addProduct(
    actor: Actor,
    saleId: string,
    body: ProductItemCreate,
  ): Promise<{ sale_id: string; warnings: WarningDto[] }> {
    return this.runner.run(async (tx) => {
      const sale = await this.sales.lockForUpdate(tx, saleId);
      const product = await this.products.lockShared(tx, body.product_id);
      assertSaleOpen(sale, null);
      if (product?.sellable !== true)
        throw new ProblemException(ErrorCode.PRODUCT_NOT_SELLABLE, 422);
      const warnings = await this.sales.addProductLine(tx, sale, product, body.quantity);
      await this.audit.emit({
        action: SALE_ITEM_ADD,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        after: { product_id: product.id, quantity: body.quantity },
        actor_user_id: actor.user_id,
      });
      return { sale_id: sale.id, warnings };
    });
  }

  /**
   * P4.SAL.05 (design D5): the quantity of an active PRODUCT line of an OPEN sale. A FINISHED sale answers 409
   * with `correction_path` `refund` for a lower quantity and none for a higher or equal one (P4-RULE-12 — no
   * difference sale holds a product; PL7); a SERVICE / TRANSPORT_FEE or removed line → 422
   * `quantity_not_allowed`; the same quantity writes nothing (no audit row).
   */
  setQuantity(
    actor: Actor,
    saleId: string,
    itemId: string,
    quantity: number,
  ): Promise<{ sale_id: string; warnings: WarningDto[] }> {
    return this.runner.run(async (tx) => {
      const sale = await this.sales.lockForUpdate(tx, saleId);
      const line = (await this.sales.lines(tx, sale.id)).find((item) => item.id === itemId);
      if (line === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      assertSaleOpen(sale, quantity < line.quantity ? 'refund' : null);
      const productId = line.product_id;
      if (
        line.line_type !== SaleItemLineType.PRODUCT ||
        line.removed_at !== null ||
        productId === null
      )
        throw new ProblemException(ErrorCode.QUANTITY_NOT_ALLOWED, 422);
      if (quantity === line.quantity) {
        this.audit.skip();
        return { sale_id: sale.id, warnings: [] };
      }
      await this.sales.setLineQuantity(tx, sale.id, line.id, quantity);
      const warnings =
        quantity > line.quantity ? await this.sales.stockWarnings(tx, sale, productId) : [];
      await this.audit.emit({
        action: SALE_ITEM_UPDATE,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        before: { item_id: line.id, quantity: line.quantity },
        after: { item_id: line.id, quantity },
        actor_user_id: actor.user_id,
      });
      return { sale_id: sale.id, warnings };
    });
  }

  /**
   * P4.SAL.05 `service_variant_id` (design D8): the combination of an option line on an OPEN sale, re-priced by
   * the quote on the visit's business date. Sale `FOR UPDATE` → the line (404) → the state (409; on FINISHED the
   * correction path comes from the new combination's price) → a removed line, a line of a simple service or a
   * product line, and the line's own variant, change nothing (200, no audit row) → the quote (422 with its
   * reason) → the line, the totals and one `sale.item_update` row with the old and the new variant.
   */
  changeOption(
    actor: Actor,
    saleId: string,
    itemId: string,
    variantId: string | null,
  ): Promise<{ sale_id: string; warnings: WarningDto[] }> {
    return this.runner.run(async (tx) => {
      const sale = await this.sales.lockForUpdate(tx, saleId);
      const line = (await this.sales.lines(tx, sale.id)).find((item) => item.id === itemId);
      if (line === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      const serviceId = line.service_id;
      const stored = line.service_variant_id;
      // An option line is a live SERVICE line that holds a variant (a simple service's quote ignores one).
      const optionLine =
        line.line_type === SaleItemLineType.SERVICE &&
        line.removed_at === null &&
        serviceId !== null &&
        stored !== null &&
        sale.visit_id !== null;
      const visit = optionLine ? await this.visitOf(tx, sale.visit_id) : null;
      let path: OptionCorrectionPath | null = null;
      if (
        optionLine &&
        visit !== null &&
        variantId !== null &&
        sale.status === SaleStatus.FINISHED
      ) {
        const quoted = await this.sales.quoteOne(tx, sale, visit, {
          service_id: serviceId,
          service_variant_id: variantId,
        });
        path = optionCorrectionPath(quoted.sold ? quoted.unit_price : null, line.unit_price_amount);
      }
      assertSaleOpen(sale, path);
      if (!optionLine || visit === null || variantId === stored) {
        this.audit.skip();
        return { sale_id: sale.id, warnings: [] };
      }
      const changedTo = await this.sales.changeOption(
        tx,
        sale,
        visit,
        { ...line, service_id: serviceId },
        variantId,
      );
      await this.audit.emit({
        action: SALE_ITEM_UPDATE,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        before: { item_id: line.id, service_variant_id: stored },
        after: { item_id: line.id, service_variant_id: changedTo },
        actor_user_id: actor.user_id,
      });
      return { sale_id: sale.id, warnings: [] };
    });
  }

  /**
   * P4.SAL.07 (add-price-override design D1): the charged price of one line of an OPEN sale, by a holder of
   * `sale.override_price` (the guard — no self rule). Sale `FOR UPDATE` → the line (404) → the state (FINISHED
   * answers 409 with the correction path of the new price — owner PO-B = A; CANCELLED without one; a difference
   * sale's line 422 `difference_line_type`) → a removed line and the line's own price change nothing (200, no
   * audit row) → a price equal to the list price resets the override (no reason; NULL reason and person),
   * any other needs a reason (400 `reason_required`) → the line, the totals, one `sale.price_override` row.
   */
  overridePrice(
    actor: Actor,
    saleId: string,
    itemId: string,
    body: PriceOverrideRequest,
  ): Promise<{ sale_id: string }> {
    const price = moneyFromWire(body.unit_price_amount);
    const reason = blank(body.reason) ? null : (body.reason ?? null);
    return this.runner.run(async (tx) => {
      const sale = await this.sales.lockForUpdate(tx, saleId);
      const line = (await this.sales.lines(tx, sale.id)).find((item) => item.id === itemId);
      if (line === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      assertSaleOpen(sale, correctionPathOfPrice(line.line_type, price, line.unit_price_amount));
      // A difference sale holds its one SERVICE or TRANSPORT_FEE line as written by P4.SAL.13 (P4.SAL.04).
      if (
        sale.visit_id === null &&
        (line.line_type === SaleItemLineType.SERVICE ||
          line.line_type === SaleItemLineType.TRANSPORT_FEE)
      )
        throw new ProblemException(ErrorCode.DIFFERENCE_LINE_TYPE, 422);
      if (line.removed_at !== null || price === line.unit_price_amount) {
        this.audit.skip();
        return { sale_id: sale.id };
      }
      const reset = price === line.list_price_amount;
      if (!reset && reason === null) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
      await this.sales.setLinePrice(tx, sale.id, line.id, {
        unit_price: price,
        reason: reset ? null : reason,
        by_user_id: reset ? null : actor.user_id,
      });
      await this.audit.emit({
        action: SALE_PRICE_OVERRIDE,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        before: { item_id: line.id, unit_price_amount: moneyToWire(line.unit_price_amount as Mmk) },
        after: { item_id: line.id, unit_price_amount: moneyToWire(price) },
        reason: reset ? null : reason,
        actor_user_id: actor.user_id,
      });
      const visit = sale.visit_id === null ? null : await this.visitOf(tx, sale.visit_id);
      await this.saleEvents.updated(tx, sale, visit, 'lines', actor.user_id);
      return { sale_id: sale.id };
    });
  }

  /** P4.SAL.04 line type 1 — a line after COMPLETE needs `added_reason` (D-VIS-05). */
  private addService(
    actor: Actor,
    saleId: string,
    body: SaleItemCreate,
  ): Promise<{ sale_id: string; warnings: WarningDto[] }> {
    return this.runner.run(async (tx) => {
      const sale = await this.sales.lockForUpdate(tx, saleId);
      assertSaleOpen(sale, 'difference_sale');
      // A sale without a visit sells products only (P4-RULE-12 · D6).
      if (sale.visit_id === null) throw new ProblemException(ErrorCode.SERVICE_REQUIRES_VISIT, 422);
      const visit = await this.visitOf(tx, sale.visit_id);
      const afterComplete = visit.status === VisitStatus.COMPLETED;
      if (afterComplete && blank(body.added_reason))
        throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
      const addedReason = blank(body.added_reason) ? null : (body.added_reason ?? null);
      const warnings = await this.sales.addServiceLines(
        tx,
        sale,
        visit,
        [{ service_id: body.service_id, service_variant_id: body.service_variant_id ?? null }],
        addedReason,
      );
      await this.audit.emit({
        action: SALE_ITEM_ADD,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        after: {
          service_id: body.service_id,
          ...(body.service_variant_id === undefined || body.service_variant_id === null
            ? {}
            : { service_variant_id: body.service_variant_id }),
          added_reason: addedReason,
        },
        actor_user_id: actor.user_id,
      });
      await this.saleEvents.updated(tx, sale, visit, 'lines', actor.user_id);
      return { sale_id: sale.id, warnings };
    });
  }

  /**
   * P4.SAL.06 — the row is kept with removed_at / by / reason (D-DAT-05); the TRANSPORT_FEE line cannot go
   * (422 transport_line_locked, for every role); the last active SERVICE
   * line of a COMPLETED visit cannot go (422 service_required). Removing a removed line changes
   * nothing (200, no audit row).
   */
  remove(
    actor: Actor,
    saleId: string,
    itemId: string,
    reason: string | null | undefined,
  ): Promise<{ sale_id: string }> {
    if (blank(reason)) throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    const text = reason as string;
    return this.runner.run(async (tx) => {
      const sale = await this.sales.lockForUpdate(tx, saleId);
      assertSaleOpen(sale, 'refund');
      const lines = await this.sales.lines(tx, sale.id);
      const line = lines.find((item) => item.id === itemId);
      if (line === undefined) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
      // The fee line of a HOME visit is written by START only and no role removes it (add-booking-visit-start D11 ·
      // P4-RULE-04 · D-SVC-06); it is judged after the 400 / 409 / 404 checks above. Its price is a price override.
      if (line.line_type === SaleItemLineType.TRANSPORT_FEE) {
        throw new ProblemException(ErrorCode.TRANSPORT_LINE_LOCKED, 422);
      }
      if (line.removed_at !== null) {
        this.audit.skip();
        return { sale_id: sale.id };
      }
      // A sale without a visit holds no SERVICE line, so the COMPLETED-visit rule below never applies.
      const visit = sale.visit_id === null ? null : await this.visitOf(tx, sale.visit_id);
      const otherServices = lines.filter(
        (item) =>
          item.id !== line.id &&
          item.line_type === SaleItemLineType.SERVICE &&
          item.removed_at === null,
      );
      if (
        visit?.status === VisitStatus.COMPLETED &&
        line.line_type === SaleItemLineType.SERVICE &&
        otherServices.length === 0
      )
        throw new ProblemException(ErrorCode.SERVICE_REQUIRED, 422);
      await this.sales.removeLine(tx, sale.id, line.id, { actor, reason: text });
      await this.audit.emit({
        action: SALE_ITEM_REMOVE,
        entity_type: 'sales',
        entity_id: sale.id,
        branch_id: sale.branch_id,
        before: { item_id: line.id, unit_price_amount: moneyToWire(line.unit_price_amount as Mmk) },
        reason: text,
        actor_user_id: actor.user_id,
      });
      await this.saleEvents.updated(tx, sale, visit, 'lines', actor.user_id);
      return { sale_id: sale.id };
    });
  }
}
