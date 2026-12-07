import { describe, expect, it } from 'vitest';

import type { RefundItemRow } from '../repositories/refunds.repository.js';
import { refundReceiptLines } from './refund-receipt-lines.js';

// add-refunds task 4.2 — the item lines of a refund receipt (spec "The refund receipt lists what was
// refunded" · AD-RCPT-01 item 5): English description with the Myanmar fallback, quantity, amount; no
// performer and no option (the receipt names none for a refund).
const item = (over: Partial<RefundItemRow>): RefundItemRow => ({
  id: 'i1',
  sale_item_id: 's1',
  line_type: 1,
  description_mm: 'မုတ်ဆိတ်ရိတ်',
  description_en: 'Shave',
  performed_by_employee_id: null,
  quantity: 1,
  amount: 3_000n,
  ...over,
});

describe('refundReceiptLines', () => {
  it('Shave 3,000 and Hair wash 2,000 keep their order, with no performer and no option', () => {
    expect(
      refundReceiptLines([
        item({}),
        item({ id: 'i2', description_en: 'Hair wash', amount: 2_000n }),
      ]),
    ).toStrictEqual([
      {
        description_en: 'Shave',
        description_mm: 'မုတ်ဆိတ်ရိတ်',
        option: null,
        performer: null,
        quantity: 1,
        unit_price_amount: 3_000,
        amount: 3_000,
      },
      expect.objectContaining({
        description_en: 'Hair wash',
        unit_price_amount: 2_000,
        amount: 2_000,
      }),
    ]);
  });

  it('no English name keeps description_en null so the template falls back to Myanmar', () => {
    expect(refundReceiptLines([item({ description_en: null })])[0]).toMatchObject({
      description_en: null,
      description_mm: 'မုတ်ဆိတ်ရိတ်',
    });
  });

  it('a product of 2 prints its unit price; a price-only line (quantity 0) prints the amount', () => {
    const lines = refundReceiptLines([
      item({ quantity: 2, amount: 24_000n }),
      item({ id: 'i2', quantity: 0, amount: 2_000n }),
    ]);
    expect(lines.map((line) => [line.quantity, line.unit_price_amount, line.amount])).toStrictEqual(
      [
        [2, 12_000, 24_000],
        [0, 2_000, 2_000],
      ],
    );
  });

  it('no items (kind 2) gives no lines', () => {
    expect(refundReceiptLines([])).toStrictEqual([]);
  });
});
