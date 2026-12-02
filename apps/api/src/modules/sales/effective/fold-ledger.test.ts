import { describe, expect, it } from 'vitest';

import { FOLD_LEDGER_VECTORS } from '../../../../test/vectors/fold-ledger-vectors.js';
import { foldLedger, ledgerOrder } from './fold-ledger.js';

// add-sale-adjustments task 1.6 — "EffectiveSale reads the sale after its ledger" (P4-RULE-15): the
// pure fold, table-driven over the shared test vector the consuming changes reuse (design D5).
describe('foldLedger — the shared test vector', () => {
  it.each(FOLD_LEDGER_VECTORS.map((vector) => [vector.name, vector] as const))(
    '%s',
    (_name, vector) => {
      expect(foldLedger(vector.stored, vector.rows)).toStrictEqual(vector.expected);
    },
  );

  it('does not modify its input', () => {
    const [vector] = FOLD_LEDGER_VECTORS.filter((item) => item.rows.length > 1);
    if (vector === undefined) throw new Error('no vector with rows');
    const before = vector.rows.map((row) => row.id);
    foldLedger(vector.stored, vector.rows);
    expect(vector.rows.map((row) => row.id)).toStrictEqual(before);
  });
});

describe('ledgerOrder', () => {
  const base = {
    adjustment_type: 9,
    payment_id: null,
    sale_item_id: null,
    new_payment_method_id: null,
    new_employee_id: null,
  };
  it('orders by time, then by id', () => {
    const early = { ...base, id: 'b', adjusted_at: new Date('2026-10-05T09:00:00Z') };
    const late = { ...base, id: 'a', adjusted_at: new Date('2026-10-05T09:00:01Z') };
    expect(ledgerOrder(early, late)).toBeLessThan(0);
    expect(ledgerOrder({ ...early, adjusted_at: late.adjusted_at }, late)).toBeGreaterThan(0);
    expect(ledgerOrder(late, late)).toBe(0);
  });
});
