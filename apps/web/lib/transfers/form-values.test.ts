import { describe, expect, it } from 'vitest';

import { ReceiverType } from '@point/shared';

import { TRANSFER_IDS, SHAMPOO_LINE, transferOf } from '../../test/transfer-fixtures';
import {
  RECEIVER_ALL,
  RECEIVER_ONE,
  differenceOf,
  draftChanges,
  draftFormSchema,
  draftValuesOf,
  emptyDraftValues,
  receiveFormSchema,
  receiveValuesOf,
} from './form-values';

// add-stock-transfers task 6.3 / 6.5 — the draft and receive forms' values and the bodies they become
// (AD-STK-04 · design D4 · D5 · D7): a quantity starts empty and a blank one is "required"; the receiver
// pair follows the type; a stored draft sends only what changed; a differing receive line needs its reason.

const issuesOf = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; code: string }[] };
}) => (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}:${issue.code}`);

const valid = () => ({
  ...emptyDraftValues(TRANSFER_IDS.B1),
  to_branch_id: TRANSFER_IDS.B3,
  receiver_type: RECEIVER_ALL,
  items: [
    {
      line_id: '',
      product_id: '0199a3f2-0000-7000-8012-000000000001',
      name_mm: 'ပိုမိတ်',
      name_en: 'Pomade',
      sku: null,
      quantity_sent: '5',
    },
  ],
});

describe('the draft form schema', () => {
  it('Scenario: A filled form becomes the create body — type 2 carries no receiver', () => {
    const parsed = draftFormSchema.safeParse(valid());
    expect(parsed.success).toBe(true);
    expect(parsed.data).toMatchObject({
      from_branch_id: TRANSFER_IDS.B1,
      receiver_type: ReceiverType.BRANCH_STAFF,
      receiver_employee_id: null,
      notes: null,
      items: [{ quantity_sent: 5 }],
    });
  });

  it('Scenario: The quantity starts empty — blank is refused at its field, "0" and text too', () => {
    for (const text of ['', ' ', '0', 'abc', '100001']) {
      const values = valid();
      values.items[0]!.quantity_sent = text;
      expect(issuesOf(draftFormSchema.safeParse(values))).toStrictEqual([
        expect.stringMatching(/^items\.0\.quantity_sent:/),
      ]);
    }
  });

  it('Scenario: Nothing chosen — the branches, the receiver and the lines are each refused', () => {
    const parsed = draftFormSchema.safeParse(emptyDraftValues(undefined));
    expect(issuesOf(parsed)).toStrictEqual(
      expect.arrayContaining([
        'from_branch_id:invalid_type',
        'to_branch_id:invalid_type',
        'receiver_type:invalid_value',
        'items:too_small',
      ]),
    );
  });

  it('Scenario: "One person" without a name is refused at the receiver', () => {
    const values = { ...valid(), receiver_type: RECEIVER_ONE };
    expect(issuesOf(draftFormSchema.safeParse(values))).toStrictEqual([
      'receiver_employee_id:custom',
    ]);
    const named = { ...values, receiver_employee_id: TRANSFER_IDS.AUNG };
    expect(draftFormSchema.safeParse(named).data).toMatchObject({
      receiver_type: ReceiverType.EMPLOYEE,
      receiver_employee_id: TRANSFER_IDS.AUNG,
    });
  });
});

describe('what an edit sends', () => {
  const stored = transferOf();
  const bodyOf = (change: (values: ReturnType<typeof draftValuesOf>) => void) => {
    const values = draftValuesOf(stored);
    change(values);
    const parsed = draftFormSchema.safeParse(values);
    expect(parsed.success).toBe(true);
    if (!parsed.success) throw new Error('invalid');
    return parsed.data;
  };

  it('Scenario: Nothing changed — nothing is sent', () => {
    expect(
      draftChanges(
        stored,
        bodyOf(() => undefined),
      ),
    ).toStrictEqual({ header: null, items: null });
  });

  it('Scenario: Only the notes changed — the header alone, no lines', () => {
    const changes = draftChanges(
      stored,
      bodyOf((v) => (v.notes = 'Monday')),
    );
    expect(changes).toStrictEqual({ header: { notes: 'Monday' }, items: null });
  });

  it('Scenario: A new receiver type sends the pair; blank notes clear the stored ones', () => {
    const changes = draftChanges(
      stored,
      bodyOf((v) => {
        v.receiver_type = RECEIVER_ALL;
        v.receiver_employee_id = undefined;
        v.notes = '';
      }),
    );
    expect(changes.header).toStrictEqual({
      receiver_type: ReceiverType.BRANCH_STAFF,
      receiver_employee_id: null,
      notes: null,
    });
  });

  it('Scenario: A quantity changed in place keeps the line id; a removed line leaves the list', () => {
    const edited = draftChanges(
      stored,
      bodyOf((v) => (v.items[0]!.quantity_sent = '4')),
    );
    expect(edited.items).toStrictEqual([
      { id: TRANSFER_IDS.L1, product_id: stored.items[0]!.product.id, quantity_sent: 4 },
    ]);
    const two = transferOf({ items: [...stored.items, SHAMPOO_LINE] });
    const removed = draftFormSchema.safeParse({
      ...draftValuesOf(two),
      items: draftValuesOf(two).items.slice(0, 1),
    });
    expect(removed.success && draftChanges(two, removed.data).items).toHaveLength(1);
  });
});

describe('the receive form schema', () => {
  const lines = transferOf().items;
  const schema = receiveFormSchema(lines);

  it('Scenario: Prefilled with the sent quantities, no reason is sent', () => {
    const parsed = schema.safeParse(receiveValuesOf({ items: lines }));
    expect(parsed.data).toStrictEqual({
      items: [{ item_id: TRANSFER_IDS.L1, quantity_received: 5 }],
    });
  });

  it('Scenario: Four of five without a reason — refused at the line’s reason', () => {
    const values = receiveValuesOf({ items: lines });
    values.items[0]!.quantity_received = '4';
    expect(issuesOf(schema.safeParse(values))).toStrictEqual(['items.0.difference_reason:custom']);
    values.items[0]!.difference_reason = 'One jar cracked on the way';
    expect(schema.safeParse(values).data?.items[0]).toStrictEqual({
      item_id: TRANSFER_IDS.L1,
      quantity_received: 4,
      difference_reason: 'One jar cracked on the way',
    });
  });

  it('Scenario: A reason on a matching line is not sent; a blank quantity is refused', () => {
    const values = receiveValuesOf({ items: lines });
    values.items[0]!.difference_reason = 'left over';
    expect(schema.safeParse(values).data?.items[0]).not.toHaveProperty('difference_reason');
    values.items[0]!.quantity_received = '';
    expect(issuesOf(schema.safeParse(values))).toStrictEqual([
      expect.stringMatching(/^items\.0\.quantity_received:/),
    ]);
  });

  it('the live difference: short is negative, over positive, text and absurd numbers none', () => {
    expect(differenceOf('4', 5)).toBe(-1);
    expect(differenceOf('6', 5)).toBe(1);
    expect(differenceOf('5', 5)).toBe(0);
    expect(differenceOf('', 5)).toBeNull();
    expect(differenceOf('x', 5)).toBeNull();
    expect(differenceOf('100001', 5)).toBeNull();
  });
});
