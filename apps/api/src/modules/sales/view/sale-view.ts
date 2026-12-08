import { Injectable } from '@nestjs/common';
import {
  type PermissionCode,
  type Mmk,
  type PaymentDto,
  RefundKind,
  type SaleDto,
  SaleItemLineType,
  type SaleItemDto,
  type WarningDto,
  businessDateOf,
  moneyToWire,
  sumMoney,
  toMmtIso,
} from '@point/shared';

import type { Actor } from '../../../common/access/actor.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Customers } from '../../booking/index.js';
import { DisplayNames } from '../../people/index.js';
import { AuditReads } from '../../platform/index.js';
import { type ActionRights, saleActions, visitlessSaleActions } from '../actions/sale-actions.js';
import { SaleCommissionEstimate } from '../commission/sale-commission-estimate.js';
import { DifferenceLinkToken } from '../difference/difference-link.js';
import {
  type EffectiveItem,
  type EffectivePayment,
  EffectiveSale,
} from '../effective/effective-sale.js';
import { type VisitForSale, isPhoneUnavailableRecorder } from '../ports/visits-port.js';
import { VisitsRegistry } from '../ports/visits-registry.js';
import { isAutomaticChange } from '../refunds/refund-flags.js';
import type { PaymentMethodRef } from '../repositories/payments.repository.js';
import { RefundsRepository } from '../repositories/refunds.repository.js';
import type { AdjustmentRow } from '../repositories/sale-adjustments.repository.js';
import { type SaleRow, SalesRepository } from '../repositories/sales.repository.js';
import { computeSaleTotals, rateToHundredths } from '../totals/sale-totals.js';
import { feeLast } from './fee-last.js';

// The one Sale mapper (P4.SAL.02 `Sale` · API-ERR-03 · API-DATA-02): every member named, amounts through
// moneyToWire, instants through toMmtIso, people by display name in the caller's language (one lookup
// for the users and one for the employees of a response). paid / remaining / change come from the
// totals rule; the stored totals are the rule's last result. The members of later changes are null
// or empty (discount, pending_discount_request, difference_of). Payments, lines and
// the ledger come from EffectiveSale in one call (add-sale-adjustments design D5): the stored members
// stay as written and the effective_* members follow the ledger (P4-RULE-15).

export interface SaleViewer {
  readonly actor: Actor;
  /** The codes that let the caller act on someone else's sale, at that sale's branch. */
  rightsAt(branchId: string): ActionRights;
  /** A code the caller holds at that branch — the handler policy of a body member (API-PERM-02). */
  can(code: PermissionCode, branchId: string): boolean;
}

type AdjustmentDto = SaleDto['adjustments'][number];
const wire = (amount: bigint): number => moneyToWire(amount as Mmk);
const isoDate = (date: Date): string => businessDateOf(date);
const isDifference = (sale: SaleRow, items: readonly EffectiveItem[]): boolean =>
  sale.visit_id === null &&
  items.some(
    (item) =>
      item.line_type === SaleItemLineType.SERVICE ||
      item.line_type === SaleItemLineType.TRANSPORT_FEE,
  );
const instant = (date: Date | null): string | null => (date === null ? null : toMmtIso(date));

@Injectable()
export class SaleView {
  constructor(
    private readonly sales: SalesRepository,
    private readonly effective: EffectiveSale,
    private readonly refunds: RefundsRepository,
    private readonly customers: Customers,
    private readonly names: DisplayNames,
    private readonly registry: VisitsRegistry,
    private readonly auditReads: AuditReads,
    private readonly estimate: SaleCommissionEstimate,
  ) {}

  async build(
    db: Tx,
    saleId: string,
    viewer: SaleViewer,
    warnings: readonly WarningDto[] = [],
  ): Promise<SaleDto | null> {
    const sale = await this.sales.find(db, saleId);
    if (sale === null) return null;
    const visit =
      sale.visit_id === null ? null : await this.registry.visits.read(db, sale.visit_id);
    return this.of(db, sale, visit, viewer, warnings);
  }

  /**
   * `Sale.actions`: a visit's actors and codes, or — for a sale without a visit — its creator's (the user of
   * its trigger INSERT audit row, P4-RULE-03). A product-only sale finishes when it holds an active line and
   * is paid in full.
   */
  private async actions(
    db: Tx,
    sale: SaleRow,
    visit: VisitForSale | null,
    viewer: SaleViewer,
    finishAllowed: boolean,
    items: readonly EffectiveItem[],
  ): Promise<SaleDto['actions']> {
    const rights = viewer.rightsAt(sale.branch_id);
    if (sale.visit_id === null)
      return visitlessSaleActions(
        {
          sale_status: sale.status,
          is_creator:
            (await this.auditReads.insertActor(db, 'sales', sale.id)) === viewer.actor.user_id,
          can_finish: finishAllowed && items.some((item) => item.removed_at === null),
        },
        rights,
      );
    return saleActions(
      {
        sale_status: sale.status,
        visit_status: visit?.status ?? null,
        is_performer: visit?.performed_by_employee_id === viewer.actor.employee_id,
        is_recorder: visit?.started_by_user_id === viewer.actor.user_id,
        is_phone_unavailable_recorder:
          visit !== null && isPhoneUnavailableRecorder(visit, viewer.actor.user_id),
      },
      rights,
    );
  }

  async of(
    db: Tx,
    sale: SaleRow,
    visit: VisitForSale | null,
    viewer: SaleViewer,
    warnings: readonly WarningDto[] = [],
  ): Promise<SaleDto> {
    const [{ items, payments, adjustments }, refunds, sums] = await Promise.all([
      this.effective.of(db, sale.id),
      this.refunds.ofSale(db, sale.id),
      this.refunds.itemSums(db, sale.id),
    ]);
    const refundedOf = new Map(sums.map((sum) => [sum.sale_item_id, sum.amount]));
    const locale = await this.names.callerLocale();
    const userIds = [
      sale.finished_by_user_id,
      ...adjustments.map((row) => row.adjusted_by_user_id),
      ...items.flatMap((item) => [item.price_override_by_user_id, item.removed_by_user_id]),
      ...payments.flatMap((p) => [
        p.recorded_by_user_id,
        p.verified_by_user_id,
        p.voided_by_user_id,
      ]),
    ].filter((id): id is string => id !== null);
    const employeeIds = [
      ...items.flatMap((item) => [
        item.performed_by_employee_id,
        item.effective_performed_by_employee_id,
      ]),
      ...payments.flatMap((payment) => [
        payment.collected_by_employee_id,
        payment.effective_collected_by_employee_id,
      ]),
      ...adjustments.map((row) => row.new_employee_id),
    ].filter((id): id is string => id !== null);
    const [users, employees, customers] = await Promise.all([
      this.names.ofUsers(userIds, locale),
      this.names.ofEmployees(employeeIds, locale),
      this.customers.summaries(db, sale.customer_id === null ? [] : [sale.customer_id]),
    ]);
    const user = (id: string | null) =>
      id === null ? null : { user_id: id, display_name: users.get(id) ?? '' };
    const employee = (id: string | null) =>
      id === null ? null : { id, display_name: employees.get(id) ?? '' };

    const totals = computeSaleTotals(
      items.map((item) => ({
        unit_price: item.unit_price_amount as Mmk,
        quantity: item.quantity,
        removed: item.removed_at !== null,
      })),
      payments.map((payment) => ({
        amount: payment.amount as Mmk,
        is_cash: payment.method.is_cash,
        voided: payment.voided_at !== null,
      })),
      // The stored rates, not the settings: a GET shows the sale as its latest write left it (D3).
      {
        service_charge: rateToHundredths(sale.service_charge_rate),
        tax: rateToHundredths(sale.tax_rate),
      },
    );

    const itemDto = (item: EffectiveItem): SaleItemDto => ({
      id: item.id,
      sort_order: item.sort_order,
      line_type: item.line_type as SaleItemDto['line_type'],
      service_id: item.service_id,
      service_variant_id: item.service_variant_id,
      product_id: item.product_id,
      booking_item_id: item.booking_item_id,
      performed_by: employee(item.performed_by_employee_id),
      effective_performed_by: employee(item.effective_performed_by_employee_id),
      description_mm: item.description_mm,
      description_en: item.description_en,
      quantity: item.quantity,
      list_price_amount: wire(item.list_price_amount),
      unit_price_amount: wire(item.unit_price_amount),
      price_overridden: item.unit_price_amount !== item.list_price_amount,
      price_override_reason: item.price_override_reason,
      price_override_by: user(item.price_override_by_user_id),
      line_discount_amount: wire(item.line_discount_amount),
      line_total_amount: wire(item.line_total_amount ?? 0n),
      refunded_amount: wire(refundedOf.get(item.id) ?? 0n),
      added_reason: item.added_reason,
      removed_at: instant(item.removed_at),
      removed_by: user(item.removed_by_user_id),
      removed_reason: item.removed_reason,
    });

    const methodRef = (method: PaymentMethodRef): PaymentDto['payment_method'] => ({
      id: method.id,
      code: method.code,
      name_mm: method.name_mm,
      name_en: method.name_en,
      kind: method.kind as PaymentDto['payment_method']['kind'],
    });
    const collectorOf = (id: string) => employee(id) ?? { id, display_name: '' };

    const adjustmentDto = (row: AdjustmentRow): AdjustmentDto => ({
      id: row.id,
      sale_id: row.sale_id,
      adjustment_type: row.adjustment_type as AdjustmentDto['adjustment_type'],
      payment_id: row.payment_id,
      sale_item_id: row.sale_item_id,
      new_payment_method: row.new_method === null ? null : methodRef(row.new_method),
      new_employee: employee(row.new_employee_id),
      reason: row.reason,
      difference_sale_id: DifferenceLinkToken.parse(row.reason)?.difference_sale_id ?? null,
      adjusted_by: user(row.adjusted_by_user_id) ?? {
        user_id: row.adjusted_by_user_id,
        display_name: '',
      },
      adjusted_at: toMmtIso(row.adjusted_at),
    });

    const paymentDto = (payment: EffectivePayment): PaymentDto => {
      const collector = collectorOf(payment.collected_by_employee_id);
      return {
        id: payment.id,
        sale_id: payment.sale_id,
        payment_method: methodRef(payment.method),
        effective_payment_method: methodRef(payment.effective_method),
        amount: wire(payment.amount),
        external_reference: payment.external_reference,
        collected_by: collector,
        effective_collected_by: collectorOf(payment.effective_collected_by_employee_id),
        received_at: toMmtIso(payment.received_at),
        recorded_by: user(payment.recorded_by_user_id) ?? {
          user_id: payment.recorded_by_user_id,
          display_name: '',
        },
        requires_verification: payment.method.requires_verification,
        verified_at: instant(payment.verified_at),
        verified_by: user(payment.verified_by_user_id),
        voided_at: instant(payment.voided_at),
        voided_by: user(payment.voided_by_user_id),
        void_reason: payment.void_reason,
        created_at: toMmtIso(payment.created_at),
      };
    };

    return {
      id: sale.id,
      branch_id: sale.branch_id,
      visit_id: sale.visit_id,
      // A sale without a visit that holds a SERVICE or TRANSPORT_FEE line is a difference sale.
      kind: isDifference(sale, items)
        ? 'difference'
        : sale.visit_id === null
          ? 'product_only'
          : 'service',
      status: sale.status as SaleDto['status'],
      customer: sale.customer_id === null ? null : (customers.get(sale.customer_id) ?? null),
      items: feeLast(items).map(itemDto),
      subtotal_amount: wire(sale.subtotal_amount),
      discount_amount: wire(sale.discount_amount),
      discount: null,
      pending_discount_request: null,
      service_charge_rate: sale.service_charge_rate.toNumber(),
      service_charge_amount: wire(sale.service_charge_amount),
      tax_rate: sale.tax_rate.toNumber(),
      tax_amount: wire(sale.tax_amount),
      total_amount: wire(sale.total_amount),
      paid_amount: wire(totals.paid),
      remaining_amount: wire(totals.remaining),
      change_due_amount: wire(totals.change_due),
      payments: payments.map(paymentDto),
      receipt_number: sale.receipt_number,
      business_date: sale.business_date === null ? null : isoDate(sale.business_date),
      finished_at: instant(sale.finished_at),
      finished_by: user(sale.finished_by_user_id),
      cancelled_at: instant(sale.cancelled_at),
      refunds: refunds.map((refund) => ({
        id: refund.id,
        kind: refund.kind as SaleDto['refunds'][number]['kind'],
        amount: wire(refund.amount),
        refund_receipt_number: refund.refund_receipt_number,
        refunded_at: toMmtIso(refund.refunded_at),
        // The change of an over-transfer is written by FINISH (owner B5): recorded reading 6.
        automatic_change: isAutomaticChange(refund, sale.finished_at),
      })),
      refunded_amount: wire(
        sumMoney(
          refunds
            .filter((refund) => refund.kind === RefundKind.SALE_REFUND)
            .map((refund) => refund.amount as Mmk),
        ),
      ),
      adjustments: adjustments.map(adjustmentDto),
      commission_estimate: await this.estimate.of(db, sale, visit, viewer.actor.employee_id),
      difference_of: null,
      actions: await this.actions(db, sale, visit, viewer, totals.finish_allowed, items),
      warnings: [...warnings],
      created_at: toMmtIso(sale.created_at),
      updated_at: toMmtIso(sale.updated_at),
    };
  }
}
