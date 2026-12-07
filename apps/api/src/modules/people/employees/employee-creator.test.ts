import type { EmployeeCreateBody, EmployeeDto } from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { Clock } from '../../../common/clock/clock.js';
import type { Tx, TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import type { UserAccounts } from '../../../common/identity/user-accounts.js';
import type { Audit } from '../../platform/index.js';
import type { CurrentCompany } from '../company/current-company.js';
import type { EmployeeCreateRepository } from '../repositories/employee-create.repository.js';
import type { EmployeeCodes } from './employee-codes.js';
import { EmployeeCreator } from './employee-creator.js';
import type { InviteMail } from './invite-mail.js';
import type { EmployeeDirectory } from './employee-directory.js';

// add-employee-management tasks 3.3 / 3.4 — the order of the create's checks (design D3 step 1): Zawgyi
// before anything runs; the next code only when none is sent; a taken e-mail or code is a 409 with
// `context.field`. No database: every collaborator is a recording fake.
const ZAWGYI =
  '\u1021\u1019\u103d\u1010\u1039 \u1043\u104a \u1005\u1019\u1039\u1038\u101e\u1015\u1039\u101c\u1019\u1039\u1038';
const NOW = new Date('2026-10-05T03:00:00Z');
const BODY: EmployeeCreateBody = { email: 'lin@point.test', name_mm: 'ကိုလင်း' };

const violation = (index: string) => ({
  code: 'P2002',
  meta: { driverAdapterError: { cause: { originalCode: '23505', constraint: { index } } } },
});

function build(options: { emailTaken?: boolean; codeTaken?: boolean } = {}) {
  const calls: string[] = [];
  const inserted: string[] = [];
  const invites: { email: string; name: string; user: string }[] = [];
  const creator = new EmployeeCreator(
    {
      insert: (_tx: Tx, row: { code: string }) => {
        calls.push('insert');
        if (options.codeTaken)
          return Promise.reject(violation('employees_company_id_employee_code_idx'));
        inserted.push(row.code);
        return Promise.resolve();
      },
      insertAssignments: () => Promise.resolve(),
    } as unknown as EmployeeCreateRepository,
    {
      run: (work: (tx: Tx) => Promise<unknown>) => {
        calls.push('run');
        return work({} as Tx);
      },
    } as unknown as TransactionRunner,
    { emit: () => Promise.resolve() } as unknown as Audit,
    {
      createInvited: () => {
        calls.push('user');
        if (options.emailTaken) return Promise.reject(violation('users_email_key'));
        return Promise.resolve('user-1');
      },
    } as unknown as UserAccounts,
    { id: () => Promise.resolve('company-1') } as unknown as CurrentCompany,
    { detail: () => Promise.resolve({} as EmployeeDto) } as unknown as EmployeeDirectory,
    { now: () => NOW } as unknown as Clock,
    {
      next: () => {
        calls.push('next');
        return Promise.resolve('E010');
      },
    } as unknown as EmployeeCodes,
    {
      send: (_tx: Tx, user: { id: string; email: string }, name: string) => {
        invites.push({ email: user.email, name, user: user.id });
        return Promise.resolve();
      },
    } as unknown as InviteMail,
  );
  return { creator, calls, inserted, invites };
}

const refused = async (start: () => Promise<unknown>): Promise<ProblemException> => {
  try {
    await start();
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('the create was not refused');
};

describe('EmployeeCreator.create', () => {
  it('Zawgyi text is refused before the transaction starts', async () => {
    const { creator, calls } = build();
    const problem = await refused(() => creator.create({ ...BODY, name_mm: ZAWGYI }));
    expect([problem.code, problem.status]).toStrictEqual(['zawgyi_text', 400]);
    expect(problem.options.errors).toStrictEqual([{ field: 'name_mm', code: 'zawgyi_text' }]);
    expect(calls).toStrictEqual([]);
  });

  it('a create without a code takes the next code first, then writes the user and the employee', async () => {
    const { creator, calls, inserted } = build();
    await creator.create(BODY);
    expect(calls).toStrictEqual(['run', 'next', 'user', 'insert']);
    expect(inserted).toStrictEqual(['E010']);
  });

  it('a null code is generated too; a sent code is kept and takes no number', async () => {
    const generated = build();
    await generated.creator.create({ ...BODY, employee_code: null });
    expect(generated.inserted).toStrictEqual(['E010']);
    const sent = build();
    await sent.creator.create({ ...BODY, employee_code: 'LIN-01' });
    expect(sent.inserted).toStrictEqual(['LIN-01']);
    expect(sent.calls).not.toContain('next');
  });

  it('a taken e-mail is 409 already_exists with context.field email, and no employee is written', async () => {
    const { creator, calls } = build({ emailTaken: true });
    const problem = await refused(() => creator.create({ ...BODY, employee_code: 'T001' }));
    expect([problem.code, problem.status]).toStrictEqual(['already_exists', 409]);
    expect(problem.options.context).toStrictEqual({ field: 'email' });
    expect(calls).not.toContain('insert');
  });

  it('a taken code is 409 already_exists with context.field employee_code', async () => {
    const { creator } = build({ codeTaken: true });
    const problem = await refused(() => creator.create({ ...BODY, employee_code: 'E004' }));
    expect([problem.code, problem.status]).toStrictEqual(['already_exists', 409]);
    expect(problem.options.context).toStrictEqual({ field: 'employee_code' });
  });

  it('the default sends one invite to the new user, after the rows are written (task 3.7)', async () => {
    const { creator, invites } = build();
    await creator.create({ ...BODY, email: 'Lin@Point.test' });
    expect(invites).toStrictEqual([{ email: 'lin@point.test', name: 'ကိုလင်း', user: 'user-1' }]);
  });

  it('send_invite = false queues no invite', async () => {
    const { creator, invites } = build();
    await creator.create({ ...BODY, send_invite: false });
    expect(invites).toStrictEqual([]);
  });

  it('a refused create queues no invite', async () => {
    const taken = build({ codeTaken: true });
    await refused(() => taken.creator.create({ ...BODY, employee_code: 'E004' }));
    const mail = build({ emailTaken: true });
    await refused(() => mail.creator.create({ ...BODY, employee_code: 'T001' }));
    expect([taken.invites, mail.invites]).toStrictEqual([[], []]);
  });
});
