import {
  type SaleAdjustmentCreate,
  ErrorCode,
  SaleAdjustmentType,
  SaleItemLineType,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import type {
  EffectiveItem,
  EffectivePayment,
  EffectiveSaleFigures,
} from '../effective/effective-sale.js';
import { AdjustmentRules, type PlanFacts } from './adjustment-rules.js';

// add-sale-adjustments task 2.4 — AdjustmentRules.plan (design D4 · P4-RULE-15 · P4-RULE-22): the row
// of each type, the targets, the natural-key replay, the reference rule and the forged difference link.
// A ledger row carries no amount, so no money is read here.
const ADMIN = 'user-admin';
const OTHER_ADMIN = 'user-other';
const KO_AUNG = 'emp-aung';
const KO_MIN = 'emp-min';
const CASH = { id: 'm-cash', code: 'CASH', requires_reference: false };
const KBZPAY = { id: 'm-kbz', code: 'KBZPAY', requires_reference: true };

const method = (entry: { id: string; code: string }) =>
  ({ id: entry.id, code: entry.code }) as EffectivePayment['effective_method'];

const payment = (over: Partial<EffectivePayment> = {}): EffectivePayment =>
  ({
    id: 'pay-1',
    voided_at: null,
    effective_method: method(KBZPAY),
    effective_collected_by_employee_id: KO_MIN,
    ...over,
  }) as EffectivePayment;

const item = (over: Partial<EffectiveItem> = {}): EffectiveItem =>
  ({
    id: 'line-shave',
    line_type: SaleItemLineType.SERVICE,
    removed_at: null,
    effective_performed_by_employee_id: KO_AUNG,
    ...over,
  }) as EffectiveItem;

const figures = (
  payments: EffectivePayment[] = [payment()],
  items: EffectiveItem[] = [item()],
): EffectiveSaleFigures => ({ sale_id: 'sale-1', payments, items, adjustments: [] });

const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({
  latest_note: null,
  new_employee_assigned: true,
  new_method: CASH,
  ...over,
});

const plan = (
  body: Partial<SaleAdjustmentCreate> & {
    adjustment_type: SaleAdjustmentCreate['adjustment_type'];
  },
  over: { effective?: EffectiveSaleFigures; facts?: PlanFacts; actor?: string } = {},
) =>
  AdjustmentRules.plan({
    body: { reason: 'Counter mistake', ...body } as SaleAdjustmentCreate,
    reason: body.reason?.trim() ?? 'Counter mistake',
    actor_user_id: over.actor ?? ADMIN,
    effective: over.effective ?? figures(),
    facts: over.facts ?? facts(),
  });

const refusal = (code: string, status: number) =>
  expect.objectContaining({ kind: 'refuse', code, status });

describe('AdjustmentRules.plan — the row of each type', () => {
  it('type 1 carries the payment and the new method only', () => {
    expect(
      plan({
        adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
        payment_id: 'pay-1',
        new_payment_method_id: CASH.id,
      }),
    ).toStrictEqual({
      kind: 'row',
      reference: null,
      row: {
        adjustment_type: 1,
        payment_id: 'pay-1',
        sale_item_id: null,
        new_payment_method_id: CASH.id,
        new_employee_id: null,
        reason: 'Counter mistake',
      },
    });
  });

  it('type 2 carries the line and the new performer only', () => {
    expect(
      plan({
        adjustment_type: SaleAdjustmentType.PERFORMER,
        sale_item_id: 'line-shave',
        new_employee_id: KO_MIN,
      }),
    ).toStrictEqual({
      kind: 'row',
      row: {
        adjustment_type: 2,
        payment_id: null,
        sale_item_id: 'line-shave',
        new_payment_method_id: null,
        new_employee_id: KO_MIN,
        reason: 'Counter mistake',
      },
    });
  });

  it('type 3 carries the payment and the new collector only', () => {
    expect(
      plan({
        adjustment_type: SaleAdjustmentType.COLLECTED_BY,
        payment_id: 'pay-1',
        new_employee_id: KO_AUNG,
      }),
    ).toStrictEqual({
      kind: 'row',
      row: {
        adjustment_type: 3,
        payment_id: 'pay-1',
        sale_item_id: null,
        new_payment_method_id: null,
        new_employee_id: KO_AUNG,
        reason: 'Counter mistake',
      },
    });
  });

  it('type 9 carries the text and no id', () => {
    expect(plan({ adjustment_type: SaleAdjustmentType.OTHER, reason: 'A note' })).toStrictEqual({
      kind: 'row',
      row: {
        adjustment_type: 9,
        payment_id: null,
        sale_item_id: null,
        new_payment_method_id: null,
        new_employee_id: null,
        reason: 'A note',
      },
    });
  });
});

describe('AdjustmentRules.plan — adjustment_target_invalid', () => {
  const invalid = refusal(ErrorCode.ADJUSTMENT_TARGET_INVALID, 422);

  it('a payment of another sale, and a voided payment', () => {
    const bodies = [
      {
        adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
        payment_id: 'pay-of-sa',
        new_payment_method_id: CASH.id,
      },
      {
        adjustment_type: SaleAdjustmentType.COLLECTED_BY,
        payment_id: 'pay-of-sa',
        new_employee_id: KO_AUNG,
      },
    ];
    for (const body of bodies) {
      expect(plan(body)).toStrictEqual(invalid);
      expect(
        plan(
          { ...body, payment_id: 'pay-1' },
          { effective: figures([payment({ voided_at: new Date('2026-10-05T10:00:00Z') })]) },
        ),
      ).toStrictEqual(invalid);
    }
  });

  it('a PRODUCT line, a TRANSPORT_FEE line, a removed line and a line of another sale', () => {
    const body = {
      adjustment_type: SaleAdjustmentType.PERFORMER,
      sale_item_id: 'line-x',
      new_employee_id: KO_MIN,
    };
    for (const line of [
      item({ id: 'line-x', line_type: SaleItemLineType.PRODUCT }),
      item({ id: 'line-x', line_type: SaleItemLineType.TRANSPORT_FEE }),
      item({ id: 'line-x', removed_at: new Date('2026-10-05T10:00:00Z') }),
    ])
      expect(plan(body, { effective: figures([payment()], [line]) })).toStrictEqual(invalid);
    expect(plan({ ...body, sale_item_id: 'line-of-sb' })).toStrictEqual(invalid);
  });
});

describe('AdjustmentRules.plan — the natural-key replay (types 1 – 3)', () => {
  it('the same effective collector and the same effective performer write nothing', () => {
    expect(
      plan({
        adjustment_type: SaleAdjustmentType.COLLECTED_BY,
        payment_id: 'pay-1',
        new_employee_id: KO_MIN,
      }),
    ).toStrictEqual({ kind: 'replay' });
    expect(
      plan({
        adjustment_type: SaleAdjustmentType.PERFORMER,
        sale_item_id: 'line-shave',
        new_employee_id: KO_AUNG,
      }),
    ).toStrictEqual({ kind: 'replay' });
  });

  it('the same effective method ignores a sent reference', () => {
    expect(
      plan(
        {
          adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
          payment_id: 'pay-1',
          new_payment_method_id: KBZPAY.id,
          external_reference: 'KBZ0001234999',
        },
        { facts: facts({ new_method: KBZPAY }) },
      ),
    ).toStrictEqual({ kind: 'replay' });
    // A moved payment: the effective method is the ledger's, not the stored one.
    expect(
      plan(
        {
          adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
          payment_id: 'pay-1',
          new_payment_method_id: CASH.id,
        },
        { effective: figures([payment({ effective_method: method(CASH) })]) },
      ),
    ).toStrictEqual({ kind: 'replay' });
  });

  it('a new performer who is not assigned to the branch is refused after the target check', () => {
    expect(
      plan(
        {
          adjustment_type: SaleAdjustmentType.PERFORMER,
          sale_item_id: 'line-shave',
          new_employee_id: 'emp-htet',
        },
        { facts: facts({ new_employee_assigned: false }) },
      ),
    ).toStrictEqual(refusal(ErrorCode.NOT_ASSIGNED_TO_BRANCH, 422));
  });
});

describe('AdjustmentRules.plan — the note (type 9)', () => {
  const note = (text: string, latest: PlanFacts['latest_note'], actor = ADMIN) =>
    plan(
      { adjustment_type: SaleAdjustmentType.OTHER, reason: text },
      { facts: facts({ latest_note: latest }), actor },
    );

  it('the same user and the same text (after trimming) is a replay', () => {
    expect(note('  Re-send  ', { reason: 'Re-send', adjusted_by_user_id: ADMIN })).toStrictEqual({
      kind: 'replay',
    });
  });

  it('another user with the same text writes a row', () => {
    expect(note('Re-send', { reason: 'Re-send', adjusted_by_user_id: OTHER_ADMIN })).toMatchObject({
      kind: 'row',
    });
  });

  it('A, B, A: the latest note is B, so the third request writes', () => {
    expect(note('A', { reason: 'B', adjusted_by_user_id: ADMIN })).toMatchObject({ kind: 'row' });
  });

  it('a text that starts with the difference-sale token is a validation error on reason', () => {
    expect(note('difference_sale:0199a3f2-0000-7000-8001-000000000001:x — y', null)).toStrictEqual(
      expect.objectContaining({
        kind: 'refuse',
        code: ErrorCode.VALIDATION,
        status: 400,
        options: { errors: [{ field: 'reason', code: 'invalid_value' }] },
      }),
    );
  });
});

describe('AdjustmentRules.plan — the reference of type 1', () => {
  const toKbz = (reference?: string) =>
    plan(
      {
        adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
        payment_id: 'pay-1',
        new_payment_method_id: KBZPAY.id,
        external_reference: reference,
      },
      {
        effective: figures([payment({ effective_method: method(CASH) })]),
        facts: facts({ new_method: KBZPAY }),
      },
    );

  it('Cash to KBZPay needs a reference: missing and blank are refused', () => {
    expect(toKbz()).toStrictEqual(refusal(ErrorCode.REFERENCE_REQUIRED, 422));
    expect(toKbz('   ')).toStrictEqual(refusal(ErrorCode.REFERENCE_REQUIRED, 422));
  });

  it('the reference is trimmed and its Myanmar digits read as 0 – 9', () => {
    expect(toKbz(' KBZ၀၀၀၁၂၃၄၅၇၂ ')).toMatchObject({ kind: 'row', reference: 'KBZ0001234572' });
  });

  it('KBZPay to Cash drops the reference', () => {
    expect(
      plan(
        {
          adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
          payment_id: 'pay-1',
          new_payment_method_id: CASH.id,
          external_reference: 'KBZ0001234572',
        },
        { facts: facts({ new_method: CASH }) },
      ),
    ).toMatchObject({ kind: 'row', reference: null });
  });

  it('an unknown method is a validation error on new_payment_method_id', () => {
    expect(
      plan(
        {
          adjustment_type: SaleAdjustmentType.PAYMENT_METHOD,
          payment_id: 'pay-1',
          new_payment_method_id: 'nope',
        },
        { facts: facts({ new_method: null }) },
      ),
    ).toMatchObject({
      code: ErrorCode.VALIDATION,
      options: { errors: [{ field: 'new_payment_method_id' }] },
    });
  });
});
