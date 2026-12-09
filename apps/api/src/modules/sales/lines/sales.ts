import { Injectable } from '@nestjs/common';
import posEn from '@point/i18n/messages/en/pos.json' with { type: 'json' };
import posMy from '@point/i18n/messages/my/pos.json' with { type: 'json' };
import {
  ErrorCode,
  LocationType,
  type Mmk,
  SaleItemLineType,
  SaleStatus,
  type WarningDto,
  lineDescription,
  ratePercentToHundredths,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Eligibility, PriceQuote, type QuotedItem } from '../../catalog/index.js';
import { type SellableProduct, StockSummary } from '../../inventory/index.js';
import { AuditReads, SettingsReader } from '../../platform/index.js';
import type { VisitForSale } from '../ports/visits-port.js';
import { PaymentsRepository } from '../repositories/payments.repository.js';
import { type ItemRow, SaleItemsRepository } from '../repositories/sale-items.repository.js';
import { type SaleRow, SalesRepository } from '../repositories/sales.repository.js';
import { type ChargeRates, type SaleTotals, computeSaleTotals } from '../totals/sale-totals.js';

// The sale side of a visit (add-walkin-visit-checkout design D1 / D4): the OPEN sale START creates, its
// service lines priced by the quote and snapshotted (P4-RULE-04 / 05 · D-SVC-04 / 08), the totals rule
// persisted under the sale lock, and the cancel of INCOMPLETE. Every method runs inside the caller's
// transaction; refusals are thrown, so the transaction keeps nothing.

/** The audit actions of the line endpoints (their @Audited lists name the same constants). */
export const SALE_ITEM_ADD = 'sale.item_add';
export const SALE_ITEM_REMOVE = 'sale.item_remove';
export const SALE_ITEM_UPDATE = 'sale.item_update';
/** P4.SAL.07 — the price of a line (P4-RULE-21). */
export const SALE_PRICE_OVERRIDE = 'sale.price_override';

@Injectable()
export class Sales {
  constructor(
    private readonly sales: SalesRepository,
    private readonly items: SaleItemsRepository,
    private readonly payments: PaymentsRepository,
    private readonly quotes: PriceQuote,
    private readonly eligibility: Eligibility,
    private readonly settings: SettingsReader,
    private readonly stock: StockSummary,
    private readonly auditReads: AuditReads,
    private readonly clock: Clock,
  ) {}

  /**
   * The active SERVICE lines (line type 1, `removed_at` null) of the sales — what a walk-in visit is
   * planned to take (add-availability-lookup design D1 · P2-RULE-10 step 3).
   */
  activeServiceLines(
    db: Tx,
    saleIds: readonly string[],
  ): Promise<{ sale_id: string; service_id: string; service_variant_id: string | null }[]> {
    return this.items.activeServiceLines(db, saleIds);
  }

  /**
   * The OPEN sale of a new visit, carrying the visit's client_request_id (API-IDEM-02). `customerId` is the
   * booking's customer for a booking visit, null for a walk-in (add-booking-visit-start design D2 step 7).
   */
  createOpenForVisit(
    tx: Tx,
    visit: { readonly id: string; readonly branch_id: string },
    key: string,
    customerId: string | null = null,
  ): Promise<SaleRow> {
    const now = this.clock.now();
    return this.sales.insertOpen(tx, {
      id: uuidV7(now.getTime()),
      client_request_id: key,
      branch_id: visit.branch_id,
      visit_id: visit.id,
      customer_id: customerId,
      at: now,
    });
  }

  /** An OPEN sale without a visit (P4.SAL.03), carrying the request key (API-IDEM-02). */
  createOpenProductOnly(tx: Tx, branchId: string, key: string): Promise<SaleRow> {
    const now = this.clock.now();
    return this.sales.insertOpen(tx, {
      id: uuidV7(now.getTime()),
      client_request_id: key,
      branch_id: branchId,
      visit_id: null,
      customer_id: null,
      at: now,
    });
  }

  findProductOnlyByKey(db: Tx, key: string): Promise<SaleRow | null> {
    return this.sales.findVisitlessByClientRequestId(db, key);
  }

  /**
   * The creator of a sale without a visit: the user of the database trigger's INSERT audit row (P4-RULE-03 —
   * no column). Read it only for a sale whose `visit_id` is null; a sale with a visit has the visit's actors.
   */
  creatorOf(db: Tx, saleId: string): Promise<string | null> {
    return this.auditReads.insertActor(db, 'sales', saleId);
  }

  /** The sale, locked FOR UPDATE; 404 not_found when there is none. */
  async lockForUpdate(tx: Tx, saleId: string): Promise<SaleRow> {
    const sale = await this.sales.lockForUpdate(tx, saleId);
    if (sale === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return sale;
  }

  find(db: Tx, saleId: string): Promise<SaleRow | null> {
    return this.sales.find(db, saleId);
  }

  findByVisit(db: Tx, visitId: string): Promise<SaleRow | null> {
    return this.sales.findByVisit(db, visitId);
  }

  /** INCOMPLETE: the sale becomes 0 CANCELLED; no receipt number is taken (P4-RULE-11). */
  async cancelForVisit(tx: Tx, saleId: string, at: Date): Promise<void> {
    await this.sales.cancel(tx, saleId, at);
  }

  /**
   * One SERVICE line per item, priced by the quote for (the sale's branch, the visit's location — a HOME
   * visit takes the HOME row, else the shop row, never the barber's own price (P4-RULE-05) — the visit
   * performer, the visit business date): list = unit price, quantity 1, the names snapshotted. An item the quote
   * cannot sell refuses the whole request with its reason (422). A service outside the performer's
   * eligibility is recorded anyway, with the warning `not_eligible` (P2-RULE-06); on a HOME visit it is refused with 422
   * `not_eligible` instead (the performer needs `home_allowed`, checked after the quote's refusals). Totals after. A line of an
   * OPTIONS service stores its variant and a description that holds the option (OS-1 · D7).
   */
  async addServiceLines(
    tx: Tx,
    sale: SaleRow,
    visit: VisitForSale,
    items: readonly {
      readonly service_id: string;
      readonly service_variant_id?: string | null;
    }[],
    addedReason: string | null,
  ): Promise<WarningDto[]> {
    if (items.length === 0) return [];
    const quote = await this.quotes.quote(tx, {
      branch_id: sale.branch_id,
      location_type: visit.location_type,
      date: visit.business_date,
      employee_id: visit.performed_by_employee_id,
      items,
    });
    const refused = quote.items.find((item) => !item.sold);
    if (refused?.reason !== undefined && refused.reason !== null) {
      throw new ProblemException(refused.reason, 422);
    }
    // A HOME visit sells only what the performer may do at home: the first service without a `home_allowed` row
    // effective on the visit's day refuses the whole request (P4-RULE-04 · P2-RULE-06 · D-SVC-06), before any line is
    // written.
    if (visit.location_type === LocationType.HOME) {
      for (const item of quote.items) {
        const allowed = await this.eligibility.isHomeAllowed(tx, {
          employee_id: visit.performed_by_employee_id,
          branch_id: sale.branch_id,
          service_id: item.service_id,
          date: visit.business_date,
        });
        if (!allowed) throw new ProblemException(ErrorCode.NOT_ELIGIBLE, 422);
      }
    }
    const warnings: WarningDto[] = [];
    const now = this.clock.now();
    for (const item of quote.items) {
      await this.items.insertServiceLine(tx, {
        id: uuidV7(now.getTime()),
        sale_id: sale.id,
        service_id: item.service_id,
        service_variant_id: item.service_variant_id,
        performed_by_employee_id: visit.performed_by_employee_id,
        ...lineText(item),
        price_amount: item.unit_price as Mmk,
        added_reason: addedReason,
        at: now,
      });
      const eligible = await this.eligibility.isEligible(tx, {
        employee_id: visit.performed_by_employee_id,
        branch_id: sale.branch_id,
        service_id: item.service_id,
        date: visit.business_date,
      });
      if (!eligible)
        warnings.push({ code: 'not_eligible', params: { service_id: item.service_id } });
    }
    await this.recomputeTotals(tx, sale.id);
    return warnings;
  }

  /**
   * The only writer of a `line_type` 3 row (add-booking-visit-start design D11 · NV-1 = A): one TRANSPORT_FEE line of the
   * HOME visit's sale, written by START from the booking's snapshot `fee_amount` (never today's setting). Quantity 1, list
   * = unit = the fee (0 stays a line — the shop pays, D-SVC-06), no discount, no performer; both descriptions are the
   * owner's snapshots of `pos.lines.transportFee`. Totals after. `SaleLines.remove` refuses to remove it
   * (422 `transport_line_locked`) and the add route takes no `line_type` 3.
   */
  async addTransportLine(
    tx: Tx,
    sale: SaleRow,
    fee: { readonly fee_amount: Mmk },
  ): Promise<string> {
    const now = this.clock.now();
    const line = await this.items.insertTransportLine(tx, {
      id: uuidV7(now.getTime()),
      sale_id: sale.id,
      description_mm: posMy.lines.transportFee,
      description_en: posEn.lines.transportFee,
      fee_amount: fee.fee_amount,
      at: now,
    });
    await this.recomputeTotals(tx, sale.id);
    return line.id;
  }

  /** The quote of one service (and variant) for the visit's branch, performer and business date. */
  async quoteOne(
    tx: Tx,
    sale: SaleRow,
    visit: VisitForSale,
    item: { readonly service_id: string; readonly service_variant_id: string | null },
  ): Promise<QuotedItem> {
    const quote = await this.quotes.quote(tx, {
      branch_id: sale.branch_id,
      location_type: visit.location_type,
      date: visit.business_date,
      employee_id: visit.performed_by_employee_id,
      items: [item],
    });
    const [quoted] = quote.items;
    if (quoted === undefined) throw new Error('the quote of one item has no item');
    return quoted;
  }

  /**
   * P4.SAL.05 steps 4 – 5 of design D8 (the caller holds the sale lock and has checked the state): the new
   * combination priced by the quote — a refusal is a 422 with its reason and the line stays — then the line's
   * variant, both prices and its snapshot text, and the totals.
   */
  async changeOption(
    tx: Tx,
    sale: SaleRow,
    visit: VisitForSale,
    line: ItemRow & { readonly service_id: string },
    variantId: string | null,
  ): Promise<string> {
    const quoted = await this.quoteOne(tx, sale, visit, {
      service_id: line.service_id,
      service_variant_id: variantId,
    });
    if (!quoted.sold || quoted.unit_price === null || quoted.service_variant_id === null) {
      throw new ProblemException(quoted.reason ?? ErrorCode.NOT_SOLD_HERE, 422);
    }
    await this.items.setVariant(tx, line.id, {
      service_variant_id: quoted.service_variant_id,
      price_amount: quoted.unit_price,
      ...lineDescription(
        { name_mm: quoted.name_mm ?? '', name_en: quoted.name_en },
        quoted.option_values ?? [],
      ),
      at: this.clock.now(),
    });
    await this.recomputeTotals(tx, sale.id);
    return quoted.service_variant_id;
  }

  /** Writes one PRODUCT line, snapshotting the product's price and names (D-STK-01 · P4-RULE-04 / 05). */
  async writeProductLine(
    tx: Tx,
    sale: SaleRow,
    product: SellableProduct,
    quantity: number,
  ): Promise<void> {
    const now = this.clock.now();
    await this.items.insertProductLine(tx, {
      id: uuidV7(now.getTime()),
      sale_id: sale.id,
      product_id: product.id,
      quantity,
      description_mm: product.name_mm,
      description_en: product.name_en,
      price_amount: product.sell_price_amount ?? 0n,
      at: now,
    });
  }

  /**
   * One PRODUCT line priced from the product as it stands under the caller's `FOR SHARE` lock, then the
   * totals and the stock warning (PL5 ★).
   */
  async addProductLine(
    tx: Tx,
    sale: SaleRow,
    product: SellableProduct,
    quantity: number,
  ): Promise<WarningDto[]> {
    await this.writeProductLine(tx, sale, product, quantity);
    await this.recomputeTotals(tx, sale.id);
    return this.stockWarnings(tx, sale, product.id);
  }

  /** The quantity of a PRODUCT line, the totals after (P4.SAL.05); the prices of the line stay. */
  async setLineQuantity(tx: Tx, saleId: string, itemId: string, quantity: number): Promise<void> {
    await this.items.setQuantity(tx, itemId, quantity, this.clock.now());
    await this.recomputeTotals(tx, saleId);
  }

  /**
   * `negative_stock` when the product's level at the sale's branch (0 without a level row) minus the
   * quantity of all this sale's active lines of it is below zero; the member carries that projected level
   * (PL5 ★ · P6-RULE-03 — 6 from 5 → −1). A read, no lock: the line is written either way.
   */
  async stockWarnings(tx: Tx, sale: SaleRow, productId: string): Promise<WarningDto[]> {
    const [levels, lines] = await Promise.all([
      this.stock.of(tx, { product_ids: [productId], branch_ids: [sale.branch_id] }),
      this.items.ofSale(tx, sale.id),
    ]);
    const onHand = levels[0]?.quantity_on_hand ?? 0;
    const wanted = lines
      .filter((line) => line.product_id === productId && line.removed_at === null)
      .reduce((sum, line) => sum + line.quantity, 0);
    const projected = onHand - wanted;
    if (projected >= 0) return [];
    return [
      {
        code: 'negative_stock',
        params: { branch_id: sale.branch_id, product_id: productId, quantity_on_hand: projected },
      },
    ];
  }

  /**
   * The charged price of a line, the totals after (P4.SAL.07 · design D1 steps 7 – 8): `reason` and `byUserId`
   * are null for a reset to the list price. The list price and the description stay.
   */
  async setLinePrice(
    tx: Tx,
    saleId: string,
    itemId: string,
    change: {
      readonly unit_price: bigint;
      readonly reason: string | null;
      readonly by_user_id: string | null;
    },
  ): Promise<void> {
    await this.items.setPrice(tx, itemId, {
      unit_price_amount: change.unit_price,
      reason: change.reason,
      by_user_id: change.by_user_id,
      at: this.clock.now(),
    });
    await this.recomputeTotals(tx, saleId);
  }

  /** Marks a line removed (the row stays — D-DAT-05) and recomputes the totals. */
  async removeLine(
    tx: Tx,
    saleId: string,
    itemId: string,
    removal: { readonly actor: Actor; readonly reason: string },
  ): Promise<void> {
    await this.items.markRemoved(tx, itemId, {
      at: this.clock.now(),
      by_user_id: removal.actor.user_id,
      reason: removal.reason,
    });
    await this.recomputeTotals(tx, saleId);
  }

  /** INCOMPLETE (design D4 step 3): locks the sale's payments; the number that are not voided. */
  async lockPayments(tx: Tx, saleId: string): Promise<number> {
    await this.payments.lockOfSale(tx, saleId);
    const rows = await this.payments.ofSale(tx, saleId);
    return rows.filter((payment) => payment.voided_at === null).length;
  }

  /** The received times of the sale's payments that are not voided (the late-entry order check). */
  async receivedAts(db: Tx, saleId: string): Promise<Date[]> {
    const rows = await this.payments.ofSale(db, saleId);
    return rows
      .filter((payment) => payment.voided_at === null)
      .map((payment) => payment.received_at);
  }

  async hasActiveServiceLine(db: Tx, saleId: string): Promise<boolean> {
    const lines = await this.items.ofSale(db, saleId);
    return lines.some(
      (line) => line.line_type === SaleItemLineType.SERVICE && line.removed_at === null,
    );
  }

  lines(db: Tx, saleId: string) {
    return this.items.ofSale(db, saleId);
  }

  /** The totals rule over the lines and payments, stored on the sale (design D8 · sales_amounts_chk). */
  async recomputeTotals(tx: Tx, saleId: string): Promise<SaleTotals> {
    const totals = await this.totalsOf(tx, saleId);
    await this.sales.writeTotals(tx, saleId, totals, this.clock.now());
    return totals;
  }

  /**
   * The two rates in force now, in hundredths of a percent: one read of four keys (CG-PERF-02), 0n for a
   * switch that is OFF (add-tax-service-charge D3 · "A switch that is OFF charges nothing").
   */
  private async chargeRates(): Promise<ChargeRates> {
    const values = await this.settings.effective([
      'sales.service_charge_enabled',
      'sales.service_charge_rate',
      'sales.tax_enabled',
      'sales.tax_rate',
    ]);
    return {
      service_charge: values['sales.service_charge_enabled']
        ? ratePercentToHundredths(values['sales.service_charge_rate'])
        : 0n,
      tax: values['sales.tax_enabled'] ? ratePercentToHundredths(values['sales.tax_rate']) : 0n,
    };
  }

  async totalsOf(db: Tx, saleId: string): Promise<SaleTotals> {
    const [lines, payments, charges] = await Promise.all([
      this.items.ofSale(db, saleId),
      this.payments.ofSale(db, saleId),
      this.chargeRates(),
    ]);
    return computeSaleTotals(
      lines.map((line) => ({
        unit_price: line.unit_price_amount as Mmk,
        quantity: line.quantity,
        removed: line.removed_at !== null,
      })),
      payments.map((payment) => ({
        amount: payment.amount as Mmk,
        is_cash: payment.method.is_cash,
        voided: payment.voided_at !== null,
      })),
      charges,
    );
  }
}

/**
 * The snapshot text of a quoted service line: the walk-in's names for a simple service, and for an OPTIONS
 * service the service and its option values (`lineDescription`, OS-1 · design D7).
 */
function lineText(item: QuotedItem): { description_mm: string; description_en: string | null } {
  const service = { name_mm: item.name_mm ?? '', name_en: item.name_en };
  return item.option_values === null
    ? { description_mm: service.name_mm, description_en: service.name_en }
    : lineDescription(service, item.option_values);
}

/**
 * A write on a sale that is not OPEN (P4-RULE-01 v1.1 · design D9): FINISHED → 409 invalid_transition
 * with the correction path of the write; CANCELLED → 409 with no path.
 */
export function assertSaleOpen(
  sale: SaleRow,
  correctionPath: 'adjustment' | 'difference_sale' | 'refund' | null,
): void {
  if (sale.status === SaleStatus.OPEN) return;
  const context: Record<string, unknown> = { status: sale.status };
  if (sale.status === SaleStatus.FINISHED && correctionPath !== null)
    context.correction_path = correctionPath;
  throw new ProblemException(ErrorCode.INVALID_TRANSITION, 409, { context });
}
