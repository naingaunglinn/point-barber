import { type SaleActionsDto, SaleStatus, VisitStatus } from '@point/shared';

// Sale.actions — what the caller may do now (AD-PERM-02 · P4-RULE-03 · add-walkin-visit-checkout design
// D2 · add-proxy-recording design D4), from the sale's state and the caller's rights; the API still
// decides on every write. Checkout actors are the performer and the recorder of a reason-1 visit (that
// visit only); lines are the performer and the recorder; a code holder acts through visit.update,
// visit.delete or sale.finish_override covering the branch, and finishing that way needs a reason. The
// flags of features not built yet are false; `override_price` is OPEN and `sale.override_price` (add-price-override); `adjust` is
// FINISHED and `sale.adjust` (add-sale-adjustments design D2).

export interface ActionRights {
  readonly visit_update: boolean;
  readonly visit_delete: boolean;
  readonly sale_finish_override: boolean;
  /** `sale.refund` covering the sale's branch (P4.RFD.02 · add-refunds D9). */
  readonly sale_refund: boolean;
  /** `sale.adjust` covering the sale's branch — the Admin's correction of a FINISHED sale. */
  readonly sale_adjust: boolean;
  /** `sale.override_price` covering the sale's branch (P4.SAL.07 · add-price-override D1): no self rule. */
  readonly sale_override_price: boolean;
  readonly sale_delete: boolean;
}

export interface ActionFacts {
  readonly sale_status: number;
  /** null for a sale without a visit (see `visitlessSaleActions`). */
  readonly visit_status: number | null;
  readonly is_performer: boolean;
  readonly is_recorder: boolean;
  /** The recorder of a visit with `proxy_reason` 1 (D-VIS-06): takes payment, finishes, marks incomplete. */
  readonly is_phone_unavailable_recorder: boolean;
}

export function saleActions(facts: ActionFacts, rights: ActionRights): SaleActionsDto {
  const open = facts.sale_status === SaleStatus.OPEN;
  const visitOpen =
    facts.visit_status === VisitStatus.STARTED || facts.visit_status === VisitStatus.COMPLETED;
  const lineActor = facts.is_performer || facts.is_recorder;
  const checkoutActor = facts.is_performer || facts.is_phone_unavailable_recorder;
  const checkout = checkoutActor || rights.sale_finish_override;
  const finish = open && facts.visit_status === VisitStatus.COMPLETED && checkout;
  return {
    edit_lines: open && visitOpen && (lineActor || rights.visit_update),
    take_payment: open && checkout,
    finish,
    finish_needs_reason: finish && !checkoutActor,
    mark_incomplete: open && visitOpen && (checkoutActor || rights.visit_delete),
    override_price: open && rights.sale_override_price,
    request_discount: false,
    refund: facts.sale_status === SaleStatus.FINISHED && rights.sale_refund,
    adjust: facts.sale_status === SaleStatus.FINISHED && rights.sale_adjust,
  };
}

export interface VisitlessFacts {
  readonly sale_status: number;
  /** The caller created the sale (P4-RULE-03). */
  readonly is_creator: boolean;
  /** At least one active line and the money rule `finish_allowed` holds (paid in full). */
  readonly can_finish: boolean;
}

/**
 * Sale.actions of a sale without a visit (add-product-lines D2 · P4-RULE-03 · P4-RULE-12): the creator needs no
 * code; another caller acts through `visit.update` (lines), `sale.finish_override` (payments, FINISH — with
 * a reason) or `sale.delete` (`mark_incomplete` = the cancel of P4.SAL.11).
 */
export function visitlessSaleActions(facts: VisitlessFacts, rights: ActionRights): SaleActionsDto {
  const open = facts.sale_status === SaleStatus.OPEN;
  const checkout = facts.is_creator || rights.sale_finish_override;
  const finish = open && checkout && facts.can_finish;
  return {
    edit_lines: open && (facts.is_creator || rights.visit_update),
    take_payment: open && checkout,
    finish,
    finish_needs_reason: finish && !facts.is_creator,
    mark_incomplete: open && (facts.is_creator || rights.sale_delete),
    override_price: open && rights.sale_override_price,
    request_discount: false,
    refund: false,
    adjust: false,
  };
}
