import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { StatusWarnings, isAssignmentEnd } from './status-warnings.js';

// The registry of add-employee-management design D7: every provider is asked, in registration order, with
// the context of the write; no provider means no warning.
const tx = {} as Tx;
const ctx = { employee_id: 'e1', branch_id: 'b1', after: '2026-10-31' };

describe('StatusWarnings', () => {
  it('answers an empty list when no provider is registered', async () => {
    expect(await new StatusWarnings().collect(tx, ctx)).toStrictEqual([]);
  });

  it('joins the warnings of the providers in registration order and hands each the context', async () => {
    const warnings = new StatusWarnings();
    const asked: unknown[] = [];
    warnings.register(async (_tx, c) => {
      asked.push(c);
      return [{ code: 'future_bookings' }];
    });
    warnings.register(async () => []);
    warnings.register(async () => [{ code: 'future_shifts' }]);
    expect(await warnings.collect(tx, ctx)).toStrictEqual([
      { code: 'future_bookings' },
      { code: 'future_shifts' },
    ]);
    expect(asked).toStrictEqual([ctx]);
  });
});

describe('isAssignmentEnd', () => {
  it('tells the context of P1.EMP.08 from the one of P1.EMP.05', () => {
    expect(isAssignmentEnd(ctx)).toBe(true);
    expect(
      isAssignmentEnd({
        employee_id: 'e1',
        status: 2,
        effective_date: '2026-10-05',
        now: new Date(),
      }),
    ).toBe(false);
  });

  it('hands a status context to the providers unchanged', async () => {
    const warnings = new StatusWarnings();
    const status = { employee_id: 'e1', status: 0, effective_date: '2026-10-05', now: new Date() };
    const asked: unknown[] = [];
    warnings.register(async (_tx, c) => {
      asked.push(c);
      return [];
    });
    await warnings.collect(tx, status);
    expect(asked).toStrictEqual([status]);
  });
});
