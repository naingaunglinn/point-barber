import { describe, expect, it } from 'vitest';

import type { PriceRow } from '../price-quote/resolve-price.js';
import type { PriceOperation } from './plan-grid-write.js';
import { planWithdraw } from './plan-withdraw.js';

// add-service-prices task 5.4 — the table of `planWithdraw` (P2.PRC.05 · P2-RULE-04 · design D6 · spec
// "Withdraw removes a scheduled grid before it takes effect"): Haircut at B3 is 8,000 and Ko Aung's own
// price 10,000, both from 2026-09-01. Rows that start on the withdrawn date are archived; the row that ended
// the day before is re-linked to the next later row, or reopened.
const KO_AUNG = 'ko-aung';
const NOW = '2026-10-05T10:00:00+06:30';
let n = 0;
const row = (members: Partial<PriceRow> & Pick<PriceRow, 'price_amount'>): PriceRow => ({
  id: `row-${(n += 1)}`,
  service_variant_id: null,
  location_type: 1,
  employee_id: null,
  duration_minutes: null,
  effective_from: '2026-09-01',
  effective_to: null,
  ...members,
});

const brief = (operations: readonly PriceOperation[]) =>
  operations.map((operation) =>
    operation.op === 'archive'
      ? `archive ${operation.row.id}`
      : operation.op === 'shorten'
        ? `set-end ${operation.row.id} → ${operation.effective_to}`
        : operation.op,
  );

describe('planWithdraw (task 5.4)', () => {
  it('one scheduled grid: the 9,000 row is archived and the 8,000 row is open again', () => {
    const eight = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const nine = row({ price_amount: 9000n, effective_from: '2026-10-06' });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG });
    const result = planWithdraw([eight, nine, own], '2026-10-06', NOW);
    expect(brief(result.operations)).toStrictEqual([
      `archive ${nine.id}`,
      `set-end ${eight.id} → null`,
    ]);
    expect(result.changes).toStrictEqual([
      {
        service_variant_id: null,
        employee_id: null,
        before: {
          price_amount: 9000,
          duration_minutes: null,
          effective_from: '2026-10-06',
          effective_to: null,
          archived_at: null,
        },
        after: {
          price_amount: 9000,
          duration_minutes: null,
          effective_from: '2026-10-06',
          effective_to: null,
          archived_at: NOW,
        },
      },
      {
        service_variant_id: null,
        employee_id: null,
        before: {
          price_amount: 8000,
          duration_minutes: null,
          effective_from: '2026-09-01',
          effective_to: '2026-10-05',
          archived_at: null,
        },
        after: {
          price_amount: 8000,
          duration_minutes: null,
          effective_from: '2026-09-01',
          effective_to: null,
          archived_at: null,
        },
      },
    ]);
  });

  it('between two scheduled grids: the 8,000 row ends 2026-10-31, the 9,500 row is unchanged', () => {
    const eight = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const nine = row({
      price_amount: 9000n,
      effective_from: '2026-10-06',
      effective_to: '2026-10-31',
    });
    const later = row({ price_amount: 9500n, effective_from: '2026-11-01' });
    expect(brief(planWithdraw([eight, nine, later], '2026-10-06', NOW).operations)).toStrictEqual([
      `archive ${nine.id}`,
      `set-end ${eight.id} → 2026-10-31`,
    ]);
  });

  it('an end-only change is not a row to withdraw: nothing starts on the date, so no operation', () => {
    const eight = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG, effective_to: '2026-10-05' });
    const result = planWithdraw([eight, own], '2026-10-06', NOW);
    expect(result.operations).toStrictEqual([]);
    expect(result.changes).toStrictEqual([]);
  });

  it('a key with a row starting on the date but no earlier row is only archived', () => {
    const first = row({ price_amount: 12000n, effective_from: '2026-10-06', location_type: 2 });
    expect(brief(planWithdraw([first], '2026-10-06', NOW).operations)).toStrictEqual([
      `archive ${first.id}`,
    ]);
  });

  it('a stopped cell is not reopened: the earlier row ended before the day before the date and stays closed', () => {
    // Stopped from 2026-10-06 (8,000 ends 10-05), sold again from 2026-10-10 at 9,000, then 10-10 is withdrawn.
    const eight = row({ price_amount: 8000n, effective_to: '2026-10-05' });
    const nine = row({ price_amount: 9000n, effective_from: '2026-10-10' });
    expect(brief(planWithdraw([eight, nine], '2026-10-10', NOW).operations)).toStrictEqual([
      `archive ${nine.id}`,
    ]);
  });

  it('every key is planned on its own: Ko Aung’s scheduled 10,500 goes while the branch row is untouched', () => {
    const branch = row({ price_amount: 8000n });
    const own = row({ price_amount: 10000n, employee_id: KO_AUNG, effective_to: '2026-10-05' });
    const raise = row({ price_amount: 10500n, employee_id: KO_AUNG, effective_from: '2026-10-06' });
    expect(brief(planWithdraw([branch, own, raise], '2026-10-06', NOW).operations)).toStrictEqual([
      `archive ${raise.id}`,
      `set-end ${own.id} → null`,
    ]);
  });

  it('option cells are separate keys: only the variant whose row starts on the date changes', () => {
    const blackOld = row({
      price_amount: 25000n,
      service_variant_id: 'black',
      effective_to: '2026-10-05',
    });
    const blackNew = row({
      price_amount: 26000n,
      service_variant_id: 'black',
      effective_from: '2026-10-06',
    });
    const brown = row({ price_amount: 28000n, service_variant_id: 'brown' });
    expect(
      brief(planWithdraw([blackOld, blackNew, brown], '2026-10-06', NOW).operations),
    ).toStrictEqual([`archive ${blackNew.id}`, `set-end ${blackOld.id} → null`]);
  });
});
