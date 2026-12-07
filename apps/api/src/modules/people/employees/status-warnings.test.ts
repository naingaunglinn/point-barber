import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { StatusWarnings } from './status-warnings.js';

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
