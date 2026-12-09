import { ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { holdsGate } from './access';

// add-dashboards design D6 / D3 — the web mirror of a gate: one code, or any code of a module (`view⁺`), at any scope, or at
// company scope only for a `private` / company gate.
const at = (code: string, scope_type: 1 | 2) => ({ code, scope_type, branch_ids: [] });
const COMPANY = ScopeType.COMPANY;
const BRANCHES = ScopeType.BRANCHES;

describe('holdsGate', () => {
  it('a code gate holds the code at any scope', () => {
    expect(
      holdsGate([at('leave.approve', BRANCHES)], { code: 'leave.approve', company: false }),
    ).toBe(true);
    expect(
      holdsGate([at('leave.decide', BRANCHES)], { code: 'leave.approve', company: false }),
    ).toBe(false);
  });

  it('a module gate holds any code of the module — a Barber’s `stock.usage` is `stock.view⁺`', () => {
    expect(holdsGate([at('stock.usage', BRANCHES)], { module: 'stock', company: false })).toBe(
      true,
    );
    expect(holdsGate([at('stockroom.view', BRANCHES)], { module: 'stock', company: false })).toBe(
      false,
    );
  });

  it('a company gate needs a company-scope grant', () => {
    expect(holdsGate([at('payroll.view', BRANCHES)], { code: 'payroll.view', company: true })).toBe(
      false,
    );
    expect(holdsGate([at('payroll.view', COMPANY)], { code: 'payroll.view', company: true })).toBe(
      true,
    );
  });
});
