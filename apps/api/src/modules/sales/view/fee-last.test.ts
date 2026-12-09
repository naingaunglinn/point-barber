import { SaleItemLineType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { feeLast } from './fee-last.js';

// add-home-service-visits task 3.7 — the order of a sale's lines (design D4 · AD-RCPT-01 #5): the active
// TRANSPORT_FEE line after the others, a stable partition.
const line = (id: string, line_type: number, removed_at: Date | null = null) => ({
  id,
  line_type,
  removed_at,
});
const ids = (lines: readonly { id: string }[]) => lines.map((item) => item.id);

describe('feeLast', () => {
  it('moves the active fee line after the services written later, keeping the others in order', () => {
    const lines = [
      line('fee', SaleItemLineType.TRANSPORT_FEE),
      line('haircut', SaleItemLineType.SERVICE),
      line('pomade', SaleItemLineType.PRODUCT),
    ];
    expect(ids(feeLast(lines))).toStrictEqual(['haircut', 'pomade', 'fee']);
  });

  it('leaves a sale without a fee line as it is, and a removed fee line where it is', () => {
    const plain = [line('a', SaleItemLineType.SERVICE), line('b', SaleItemLineType.PRODUCT)];
    expect(ids(feeLast(plain))).toStrictEqual(['a', 'b']);
    const removed = [
      line('fee', SaleItemLineType.TRANSPORT_FEE, new Date('2026-10-05T00:00:00Z')),
      line('a', SaleItemLineType.SERVICE),
    ];
    expect(ids(feeLast(removed))).toStrictEqual(['fee', 'a']);
  });

  it('does not change its input', () => {
    const lines = [
      line('fee', SaleItemLineType.TRANSPORT_FEE),
      line('a', SaleItemLineType.SERVICE),
    ];
    feeLast(lines);
    expect(ids(lines)).toStrictEqual(['fee', 'a']);
  });
});
