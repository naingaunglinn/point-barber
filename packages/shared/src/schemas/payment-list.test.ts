import { describe, expect, it } from 'vitest';

import { paymentListQuerySchema } from './payment-list.js';

// add-daily-closing task 1.6 — the P4.PAY.01 query (spec "Filters use the effective method and
// collector, the sale business date and exact search"): ids are uuids, `from` is not after `to`,
// `limit` is at most 100, `sale_status` is repeatable and defaults to FINISHED, `include_voided` to false.

const ID = '5a1d2f0e-6c0b-4b8e-9d57-0c1f2f3a4b5c';
const parse = (query: Record<string, unknown>) => paymentListQuerySchema.safeParse(query);
const issueOf = (query: Record<string, unknown>) => {
  const result = parse(query);
  if (result.success) throw new Error('expected a failure');
  return result.error.issues;
};

describe('add-daily-closing · paymentListQuerySchema (task 1.6)', () => {
  it('defaults: 25 rows, FINISHED sales, no voided payments', () => {
    expect(parse({}).data).toMatchObject({ limit: 25, include_voided: false, sale_status: [2] });
  });

  it('reads the filters of the scenario "Unverified KBZPay"', () => {
    expect(
      parse({
        branch_id: ID,
        from: '2026-10-05',
        to: '2026-10-05',
        requires_verification: 'true',
        verified: 'false',
      }).data,
    ).toMatchObject({ requires_verification: true, verified: false, from: '2026-10-05' });
  });

  it('spec "Bad range": from after to is a validation issue on from; the same day passes', () => {
    expect(issueOf({ from: '2026-10-06', to: '2026-10-05' })).toMatchObject([{ path: ['from'] }]);
    expect(parse({ from: '2026-10-05', to: '2026-10-05' }).success).toBe(true);
  });

  it('a non-uuid id is refused, on each of the three id filters', () => {
    for (const name of ['branch_id', 'payment_method_id', 'collected_by_employee_id']) {
      expect(issueOf({ [name]: 'not-a-uuid' })).toMatchObject([{ path: [name] }]);
      expect(parse({ [name]: ID }).success).toBe(true);
    }
  });

  it('limit: 100 passes, 101 and 0 are refused', () => {
    expect(parse({ limit: '100' }).success).toBe(true);
    expect(issueOf({ limit: '101' })).toMatchObject([{ path: ['limit'] }]);
    expect(issueOf({ limit: '0' })).toMatchObject([{ path: ['limit'] }]);
  });

  it('sale_status is repeatable; one value or a list; 3 and a blank are refused', () => {
    expect(parse({ sale_status: '1' }).data?.sale_status).toStrictEqual([1]);
    expect(parse({ sale_status: ['1', '2'] }).data?.sale_status).toStrictEqual([1, 2]);
    expect(parse({ sale_status: '3' }).success).toBe(false);
    expect(parse({ sale_status: '' }).success).toBe(false);
  });

  it('a flag other than true or false is refused', () => {
    expect(parse({ verified: 'yes' }).success).toBe(false);
    expect(parse({ include_voided: 'true' }).data?.include_voided).toBe(true);
  });
});
