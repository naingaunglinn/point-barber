import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { AssignmentLock, assignmentLockKey } from './assignment-lock.js';

// add-commission-plans task 1.7 (design D4 · CG-DB-08) — the advisory key is exactly
// `commission:<employee_id>` and the lock is transaction-level and exclusive.

const EMPLOYEE = '0199a3f2-0000-7000-8000-0000000000e4';

describe('AssignmentLock', () => {
  it('the key string is commission:<employee_id>', () => {
    expect(assignmentLockKey(EMPLOYEE)).toBe(`commission:${EMPLOYEE}`);
  });

  it('acquire runs one pg_advisory_xact_lock on hashtextextended(key, 0)', async () => {
    const statements: { sql: string; values: unknown[] }[] = [];
    const tx = {
      $executeRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
        statements.push({ sql: strings.join('?').replace(/\s+/g, ' ').trim(), values });
        return Promise.resolve(1);
      },
    } as unknown as Tx;
    await new AssignmentLock().acquire(tx, EMPLOYEE);
    expect(statements).toStrictEqual([
      {
        sql: 'SELECT pg_advisory_xact_lock(hashtextextended(?, 0))',
        values: [`commission:${EMPLOYEE}`],
      },
    ]);
  });
});
