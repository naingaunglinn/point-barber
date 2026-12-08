import { SaleStatus, VisitStatus } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type ActionRights, saleActions, visitlessSaleActions } from './sale-actions.js';

// add-walkin-visit-checkout task 6.12 — Sale.actions from the state and the caller's rights
// (AD-PERM-02 · P4-RULE-03 · design D2): the performer needs no code; a code holder acts through
// visit.update / visit.delete / sale.finish_override, and finishing through the override needs a
// reason; a colleague without a code gets nothing. The flags of absent features are always false.
const none: ActionRights = {
  visit_update: false,
  visit_delete: false,
  sale_finish_override: false,
  sale_adjust: false,
  sale_refund: false,
  sale_override_price: false,
  sale_delete: false,
};
const manager: ActionRights = {
  visit_update: true,
  visit_delete: true,
  sale_finish_override: true,
  sale_adjust: false,
  sale_refund: false,
  sale_override_price: true,
  sale_delete: true,
};
const open = (visit: number) => ({ sale_status: SaleStatus.OPEN, visit_status: visit });

const absent = { override_price: false, request_discount: false, refund: false, adjust: false };

describe('saleActions', () => {
  it('the performer of a COMPLETED visit: everything, no reason needed', () => {
    expect(
      saleActions(
        {
          ...open(VisitStatus.COMPLETED),
          is_performer: true,
          is_recorder: true,
          is_phone_unavailable_recorder: false,
        },
        none,
      ),
    ).toStrictEqual({
      edit_lines: true,
      take_payment: true,
      finish: true,
      finish_needs_reason: false,
      mark_incomplete: true,
      ...absent,
    });
  });

  it('a STARTED visit: lines and payments, no Finish yet', () => {
    expect(
      saleActions(
        {
          ...open(VisitStatus.STARTED),
          is_performer: true,
          is_recorder: true,
          is_phone_unavailable_recorder: false,
        },
        none,
      ),
    ).toMatchObject({ edit_lines: true, take_payment: true, finish: false, mark_incomplete: true });
  });

  it('Ma Hnin with the codes for the branch: Finish through the override needs a reason', () => {
    expect(
      saleActions(
        {
          ...open(VisitStatus.COMPLETED),
          is_performer: false,
          is_recorder: false,
          is_phone_unavailable_recorder: false,
        },
        manager,
      ),
    ).toStrictEqual({
      edit_lines: true,
      take_payment: true,
      finish: true,
      finish_needs_reason: true,
      mark_incomplete: true,
      ...absent,
      override_price: true,
    });
  });

  it('Ko Min, a colleague without a code: nothing', () => {
    expect(
      saleActions(
        {
          ...open(VisitStatus.COMPLETED),
          is_performer: false,
          is_recorder: false,
          is_phone_unavailable_recorder: false,
        },
        none,
      ),
    ).toStrictEqual({
      edit_lines: false,
      take_payment: false,
      finish: false,
      finish_needs_reason: false,
      mark_incomplete: false,
      ...absent,
    });
  });

  it('the recorder who is not the performer may edit lines only', () => {
    expect(
      saleActions(
        {
          ...open(VisitStatus.STARTED),
          is_performer: false,
          is_recorder: true,
          is_phone_unavailable_recorder: false,
        },
        none,
      ),
    ).toMatchObject({ edit_lines: true, take_payment: false, mark_incomplete: false });
  });

  it.each([
    ['FINISHED', SaleStatus.FINISHED, VisitStatus.FINISHED],
    ['CANCELLED', SaleStatus.CANCELLED, VisitStatus.INCOMPLETE],
  ])('a %s sale: no action, whoever asks', (_, sale, visit) => {
    const actions = saleActions(
      {
        sale_status: sale,
        visit_status: visit,
        is_performer: true,
        is_recorder: true,
        is_phone_unavailable_recorder: false,
      },
      manager,
    );
    expect(Object.values(actions).every((flag) => !flag)).toBe(true);
  });

  // add-proxy-recording task 3.4 — design D4 · D-VIS-06 / 12 · P4-RULE-03.
  describe('a visit recorded for another barber', () => {
    const proxy1 = {
      is_performer: false,
      is_recorder: true,
      is_phone_unavailable_recorder: true,
    };
    const proxy2 = { ...proxy1, is_phone_unavailable_recorder: false };

    it('the reason-1 recorder pays, finishes without a reason and may mark incomplete', () => {
      expect(saleActions({ ...open(VisitStatus.COMPLETED), ...proxy1 }, none)).toStrictEqual({
        edit_lines: true,
        take_payment: true,
        finish: true,
        finish_needs_reason: false,
        mark_incomplete: true,
        ...absent,
      });
    });

    it('the reason-1 recorder of a STARTED visit pays and marks incomplete, no Finish yet', () => {
      expect(saleActions({ ...open(VisitStatus.STARTED), ...proxy1 }, none)).toMatchObject({
        edit_lines: true,
        take_payment: true,
        finish: false,
        mark_incomplete: true,
      });
    });

    it('the reason-2 recorder edits lines and nothing else', () => {
      expect(saleActions({ ...open(VisitStatus.COMPLETED), ...proxy2 }, none)).toStrictEqual({
        edit_lines: true,
        take_payment: false,
        finish: false,
        finish_needs_reason: false,
        mark_incomplete: false,
        ...absent,
      });
    });

    it('the performer keeps every action on his own visit', () => {
      expect(
        saleActions(
          {
            ...open(VisitStatus.COMPLETED),
            is_performer: true,
            is_recorder: false,
            is_phone_unavailable_recorder: false,
          },
          none,
        ),
      ).toMatchObject({ take_payment: true, finish: true, finish_needs_reason: false });
    });

    it('Ma Hnin with the codes still needs a reason to finish', () => {
      expect(
        saleActions(
          {
            ...open(VisitStatus.COMPLETED),
            is_performer: false,
            is_recorder: false,
            is_phone_unavailable_recorder: false,
          },
          manager,
        ),
      ).toMatchObject({ finish: true, finish_needs_reason: true, mark_incomplete: true });
    });

    it('a reason-2 recorder who holds the codes finishes with a reason', () => {
      expect(saleActions({ ...open(VisitStatus.COMPLETED), ...proxy2 }, manager)).toMatchObject({
        take_payment: true,
        finish: true,
        finish_needs_reason: true,
      });
    });
  });

  // add-price-override task 3.1 — AD-PERM-02 · P4.SAL.02 · design D1: `override_price` = the code for the sale's
  // branch on an OPEN sale — no self rule, so the performer without the code never gets it.
  describe('override_price (add-price-override task 3.1)', () => {
    const facts = (sale_status: number, performer = false) => ({
      sale_status,
      visit_status: VisitStatus.STARTED,
      is_performer: performer,
      is_recorder: performer,
      is_phone_unavailable_recorder: false,
    });

    it('Ma Hnin (the code at B3) on an OPEN sale: true', () => {
      expect(saleActions(facts(SaleStatus.OPEN), manager).override_price).toBe(true);
    });

    it('Ko Aung, the performer without the code: false, though every other control is his', () => {
      const actions = saleActions(facts(SaleStatus.OPEN, true), none);
      expect(actions.override_price).toBe(false);
      expect(actions.edit_lines).toBe(true);
    });

    it('a holder who also performed the line keeps the flag (P4-RULE-05: no self rule)', () => {
      expect(saleActions(facts(SaleStatus.OPEN, true), manager).override_price).toBe(true);
    });

    it.each([
      ['FINISHED', SaleStatus.FINISHED],
      ['CANCELLED', SaleStatus.CANCELLED],
    ])('Ma Hnin on a %s sale: false', (_name, status) => {
      expect(saleActions(facts(status), manager).override_price).toBe(false);
    });

    it('a sale without a visit: the holder on an OPEN one, nobody else', () => {
      const sale = { sale_status: SaleStatus.OPEN, is_creator: true, can_finish: false };
      expect(visitlessSaleActions({ ...sale, is_creator: false }, manager).override_price).toBe(
        true,
      );
      expect(visitlessSaleActions(sale, none).override_price).toBe(false);
      expect(
        visitlessSaleActions({ ...sale, sale_status: SaleStatus.FINISHED }, manager).override_price,
      ).toBe(false);
    });
  });

  describe('refund and adjust (add-refunds task 2.5 · add-sale-adjustments task 2.1)', () => {
    const facts = (sale_status: number) => ({
      sale_status,
      visit_status: VisitStatus.FINISHED,
      is_performer: true,
      is_recorder: true,
      is_phone_unavailable_recorder: false,
    });
    const admin: ActionRights = { ...manager, sale_adjust: true };
    const holder: ActionRights = { ...manager, sale_refund: true };

    it('adjust: true only for a FINISHED sale and a holder of sale.adjust', () => {
      expect(saleActions(facts(SaleStatus.FINISHED), admin).adjust).toBe(true);
      expect(saleActions(facts(SaleStatus.FINISHED), manager).adjust).toBe(false);
      expect(saleActions(facts(SaleStatus.FINISHED), none).adjust).toBe(false);
    });

    it('adjust: false for an OPEN and a CANCELLED sale, also for the Admin', () => {
      expect(saleActions(facts(SaleStatus.OPEN), admin).adjust).toBe(false);
      expect(saleActions(facts(SaleStatus.CANCELLED), admin).adjust).toBe(false);
    });

    it.each([
      ['a FINISHED sale and the code', SaleStatus.FINISHED, holder, true],
      ['a FINISHED sale, no code (Ma Hnin, or the performer)', SaleStatus.FINISHED, manager, false],
      ['an OPEN sale and the code', SaleStatus.OPEN, holder, false],
      ['a CANCELLED sale and the code', SaleStatus.CANCELLED, holder, false],
    ])('refund: %s', (_name, status, rights, expected) => {
      expect(saleActions(facts(status), rights).refund).toBe(expected);
    });
  });
});

describe('visitlessSaleActions — a product-only sale (P4-RULE-03 · P4-RULE-12)', () => {
  const sale = { sale_status: SaleStatus.OPEN, is_creator: true, can_finish: false };

  it('the creator with Pomade and no payment: lines, payment and cancel, no Finish yet', () => {
    expect(visitlessSaleActions(sale, none)).toStrictEqual({
      edit_lines: true,
      take_payment: true,
      finish: false,
      finish_needs_reason: false,
      mark_incomplete: true,
      ...absent,
    });
  });

  it('the creator of a paid sale finishes with no reason', () => {
    expect(visitlessSaleActions({ ...sale, can_finish: true }, none)).toMatchObject({
      finish: true,
      finish_needs_reason: false,
    });
  });

  it('Ma Hnin finishes a colleague’s paid sale only with a reason', () => {
    expect(
      visitlessSaleActions({ ...sale, is_creator: false, can_finish: true }, manager),
    ).toMatchObject({
      edit_lines: true,
      take_payment: true,
      finish: true,
      finish_needs_reason: true,
      mark_incomplete: true,
    });
  });

  it('a colleague with no code gets nothing; a cancelled or finished sale gets nothing', () => {
    const nothing = {
      edit_lines: false,
      take_payment: false,
      finish: false,
      finish_needs_reason: false,
      mark_incomplete: false,
      ...absent,
    };
    expect(visitlessSaleActions({ ...sale, is_creator: false }, none)).toStrictEqual(nothing);
    expect(
      visitlessSaleActions(
        { ...sale, sale_status: SaleStatus.CANCELLED, can_finish: true },
        manager,
      ),
    ).toStrictEqual(nothing);
    expect(
      visitlessSaleActions(
        { ...sale, sale_status: SaleStatus.FINISHED, can_finish: true },
        manager,
      ),
    ).toStrictEqual(nothing);
  });
});
