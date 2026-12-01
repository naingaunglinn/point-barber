import { describe, expect, it } from 'vitest';

import { GrantSet } from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { assertRecomputeBranch, assertUsageBranch } from './stock-reach.js';

// add-stock-levels-usage task 2.4 — the branch checks the stock routes do after the guard (design D2 ·
// P6-RULE-06 · API-PERM-03 v1.6): the usage answers 403 `out_of_scope`, the recompute 403 `forbidden`.
const B1 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e01';
const B3 = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e03';

/** A caller holding `code` for the branches (scope_type 2) or company-wide (1). */
function grants(code: string, branches: readonly string[] | 'company'): GrantSet {
  return GrantSet.build(
    {
      assignments: [
        {
          code,
          module: 'stock',
          scope_type: branches === 'company' ? 1 : 2,
          revoked_at: null,
          permission_archived_at: null,
          role_archived_at: null,
          role_status: 1,
          branch_ids: branches === 'company' ? [] : branches,
        },
      ],
      branches: [],
    },
    '2026-10-05',
  );
}

const refusal = (run: () => void): ProblemException => {
  try {
    run();
  } catch (error) {
    if (error instanceof ProblemException) return error;
    throw error;
  }
  throw new Error('expected a refusal');
};

describe('assertUsageBranch', () => {
  it('passes a branch the stock.usage grant covers, and any branch at company scope', () => {
    expect(() => assertUsageBranch(grants('stock.usage', [B3]), B3)).not.toThrow();
    expect(() => assertUsageBranch(grants('stock.usage', 'company'), B1)).not.toThrow();
  });

  it('refuses another branch with 403 out_of_scope', () => {
    const problem = refusal(() => assertUsageBranch(grants('stock.usage', [B3]), B1));
    expect(problem.status).toBe(403);
    expect(problem.code).toBe('out_of_scope');
  });

  it('a caller whose only stock code is stock.view covers no usage branch', () => {
    expect(refusal(() => assertUsageBranch(grants('stock.view', [B3]), B3)).code).toBe(
      'out_of_scope',
    );
  });
});

describe('assertRecomputeBranch', () => {
  it('an omitted or null branch passes — it means every branch the grant covers', () => {
    expect(() => assertRecomputeBranch(grants('stock.update', [B3]), undefined)).not.toThrow();
    expect(() => assertRecomputeBranch(grants('stock.update', [B3]), null)).not.toThrow();
  });

  it('a covered branch passes; another is 403 forbidden naming stock.update', () => {
    expect(() => assertRecomputeBranch(grants('stock.update', [B3]), B3)).not.toThrow();
    const problem = refusal(() => assertRecomputeBranch(grants('stock.update', [B3]), B1));
    expect(problem.status).toBe(403);
    expect(problem.code).toBe('forbidden');
    expect(problem.options.context).toStrictEqual({ required: 'stock.update' });
  });
});
