import { describe, expect, it } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { EmployeeRepository } from '../repositories/employee.repository.js';
import { EmployeeCodes } from './employee-codes.js';

// add-employee-management task 3.3 — `EmployeeCodes.next` (design D5 · owner EM1): the lock first, then ONE
// aggregate read of the highest number of the prefix, then the next code; and the repository's read.
const COMPANY = '0199a3f2-0000-7000-8000-000000000001';

/** A repository whose highest number is fixed; records the order of its calls. */
function fixedRepository(highest: bigint | null) {
  const calls: string[] = [];
  const repository = {
    lockEmployeeCodes: () => {
      calls.push('lock');
      return Promise.resolve();
    },
    highestCodeNumber: (_tx: Tx, _company: string, prefix: string) => {
      calls.push(`highest:${prefix}`);
      return Promise.resolve(highest);
    },
  } as unknown as EmployeeRepository;
  return { calls, codes: new EmployeeCodes(repository) };
}

const tx = {} as Tx;

describe('EmployeeCodes.next', () => {
  it('E009 is the highest of E### → E010; E010 → E011', async () => {
    expect(await fixedRepository(9n).codes.next(tx, COMPANY)).toBe('E010');
    expect(await fixedRepository(10n).codes.next(tx, COMPANY)).toBe('E011');
  });

  it('no code of the prefix yet → the first number; PT#### gives PT0001', async () => {
    expect(await fixedRepository(null).codes.next(tx, COMPANY)).toBe('E001');
    expect(await fixedRepository(null).codes.next(tx, COMPANY, 'PT####')).toBe('PT0001');
  });

  it('a number wider than the run is not truncated', async () => {
    expect(await fixedRepository(999n).codes.next(tx, COMPANY)).toBe('E1000');
  });

  it('takes the lock before the read, and reads once with the prefix of the format', async () => {
    const { calls, codes } = fixedRepository(9n);
    await codes.next(tx, COMPANY, 'PT####');
    expect(calls).toStrictEqual(['lock', 'highest:PT']);
  });
});

describe('EmployeeRepository.highestCodeNumber', () => {
  const repositoryWith = (highest: string | null) => {
    const statements: { sql: string; values: unknown[] }[] = [];
    const fake = {
      $queryRaw: (strings: TemplateStringsArray, ...values: unknown[]) => {
        statements.push({ sql: strings.join('?').replace(/\s+/g, ' ').trim(), values });
        return Promise.resolve([{ highest }]);
      },
    } as unknown as Tx;
    return { fake, statements };
  };

  it('runs one aggregate query for the company and the prefix, and reads the number as a bigint', async () => {
    const { fake, statements } = repositoryWith('9');
    expect(await new EmployeeRepository().highestCodeNumber(fake, COMPANY, 'E')).toBe(9n);
    expect(statements).toHaveLength(1);
    expect(statements[0]?.sql).toContain('max(');
    expect(statements[0]?.values).toContain('E');
    expect(statements[0]?.values).toContain(COMPANY);
  });

  it('is null when no code has the prefix', async () => {
    const { fake } = repositoryWith(null);
    expect(await new EmployeeRepository().highestCodeNumber(fake, COMPANY, 'PT')).toBeNull();
  });
});
