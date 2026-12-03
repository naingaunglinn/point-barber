import type { CatalogueRow } from '@point/shared';
import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { InvalidEmit } from './notification-errors.js';
import { RecipientDirectory, type RecipientReads } from './recipient-directory.js';
import { RecipientRules } from './recipient-rules.js';

// add-notifications-inbox task 3.5 — the selection of the four rules (P8-RULE-02 · design D4) with a fake
// people port: the SQL of the port has its own integration tests in notifications-emit.int.test.ts.
const tx = {} as Tx;
const row = (rule: number, rest: Partial<CatalogueRow> = {}): CatalogueRow => ({
  code: 'x.y',
  category: 1,
  mandatory: false,
  recipient_rule: rule,
  related_code: 'settings.update',
  exclude_actor: true,
  template_key: 'notification.x.y',
  link_pattern: null,
  toast: false,
  emitted_by: 'test',
  ...rest,
});
const input = { branch_id: 'b3', recipients: undefined, on_date: '2026-10-05' };

function rules(reads: Partial<RecipientReads>) {
  const directory = new RecipientDirectory();
  directory.use({
    companyScopeHolders: async () => [],
    branchScopeHolders: async () => [],
    companyAdmins: async () => ['admin'],
    staffAssignedTo: async () => ['s1', 's2'],
    assignedTo: async (_tx, ids) => [...ids],
    signInEligible: async (_tx, ids) => [...ids],
    ...reads,
  });
  const log = { warn: vi.fn() };
  return { rules: new RecipientRules(directory, log as unknown as Logger), log };
}

describe('RecipientRules', () => {
  it('rule 1: the company-scope holders, else the company admins, else the explicit list', async () => {
    expect(
      await rules({ companyScopeHolders: async () => ['holder'] }).rules.resolve(tx, row(1), input),
    ).toStrictEqual(['holder']);
    expect(await rules({}).rules.resolve(tx, row(1), input)).toStrictEqual(['admin']);
    expect(
      await rules({}).rules.resolve(tx, row(1, { related_code: undefined }), input),
    ).toStrictEqual(['admin']);
    expect(
      await rules({}).rules.resolve(tx, row(1), { ...input, recipients: ['u'] }),
    ).toStrictEqual(['u']);
  });

  it('rule 2: branch holders plus the company holders assigned to the branch on the date', async () => {
    const { rules: r } = rules({
      branchScopeHolders: async () => ['hnin'],
      companyScopeHolders: async () => ['kyaw', 'ops'],
      assignedTo: async () => ['kyaw'],
    });
    expect(await r.resolve(tx, row(2), input)).toStrictEqual(['hnin', 'kyaw']);
    await expect(r.resolve(tx, row(2), { ...input, branch_id: null })).rejects.toBeInstanceOf(
      InvalidEmit,
    );
  });

  it('rule 3: exactly the named users; none named is empty and warns with the code', async () => {
    const { rules: r, log } = rules({});
    expect(await r.resolve(tx, row(3), { ...input, recipients: ['a'] })).toStrictEqual(['a']);
    expect(await r.resolve(tx, row(3), input)).toStrictEqual([]);
    expect(log.warn).toHaveBeenCalledWith({ code: 'x.y' }, expect.any(String));
  });

  it('rule 4: the staff of the branch, or the named receiver', async () => {
    const { rules: r } = rules({});
    expect(await r.resolve(tx, row(4), input)).toStrictEqual(['s1', 's2']);
    expect(await r.resolve(tx, row(4), { ...input, recipients: ['min'] })).toStrictEqual(['min']);
  });
});
