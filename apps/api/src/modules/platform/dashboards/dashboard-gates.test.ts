import { ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { GrantSet } from '../../../common/access/grant-set.js';
import { branchesOf, holdsGate } from './dashboard-gates.js';

// add-dashboards task 1.3 — gate resolution from the grant set (spec "A tile covers the branches its own code
// reaches" · design D3 · API-PERM-03 / 07). B1, B2, B3 are the branches of the fixture company.
const [B1, B2, B3] = ['b1', 'b2', 'b3'];
const ALL = [B1, B2, B3];

function grants(rows: { code: string; module: string; company: boolean; branches?: string[] }[]) {
  return GrantSet.build(
    {
      assignments: rows.map((row) => ({
        code: row.code,
        module: row.module,
        scope_type: row.company ? ScopeType.COMPANY : ScopeType.BRANCHES,
        revoked_at: null,
        permission_archived_at: null,
        role_archived_at: null,
        role_status: 1,
        branch_ids: row.branches ?? [],
      })),
      branches: [],
    },
    '2026-10-05',
  );
}

const sales = { code: 'report_sales.view', company: false };

describe('branchesOf', () => {
  it('gives a company-scope holder every branch and a branch-scope holder their own', () => {
    const admin = grants([{ code: 'report_sales.view', module: 'report_sales', company: true }]);
    const manager = grants([
      { code: 'report_sales.view', module: 'report_sales', company: false, branches: [B3] },
    ]);
    expect(branchesOf(sales, admin, ALL)).toStrictEqual(ALL);
    expect(branchesOf(sales, manager, ALL)).toStrictEqual([B3]);
  });

  it('narrows to branch_id, and leaves a branch outside the grant out (no error)', () => {
    const manager = grants([
      { code: 'report_sales.view', module: 'report_sales', company: false, branches: [B3] },
    ]);
    expect(branchesOf(sales, manager, ALL, B3)).toStrictEqual([B3]);
    expect(branchesOf(sales, manager, ALL, B1)).toStrictEqual([]);
  });

  it('gives nothing to a caller who does not hold the code (a barber)', () => {
    expect(branchesOf(sales, grants([]), ALL)).toStrictEqual([]);
  });

  it('a company gate (a private code) needs a company-scope assignment — branch scope reaches nothing', () => {
    const pay = { code: 'payroll.view', company: true };
    const branchOnly = grants([
      { code: 'payroll.view', module: 'payroll', company: false, branches: [B3] },
    ]);
    const company = grants([{ code: 'payroll.view', module: 'payroll', company: true }]);
    expect(branchesOf(pay, branchOnly, ALL)).toStrictEqual([]);
    expect(holdsGate(pay, branchOnly)).toBe(false);
    expect(branchesOf(pay, company, ALL)).toStrictEqual(ALL);
  });

  it('a view⁺ gate takes the branches of any code of the module', () => {
    const stock = { module: 'stock', company: false };
    const holder = grants([
      { code: 'stock.view', module: 'stock', company: false, branches: [B1] },
      { code: 'stock.adjust', module: 'stock', company: false, branches: [B3] },
    ]);
    expect(branchesOf(stock, holder, ALL)).toStrictEqual([B1, B3]);
    expect(branchesOf({ module: 'stock', company: true }, holder, ALL)).toStrictEqual([]);
  });
});
