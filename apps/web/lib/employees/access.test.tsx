// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ScopeType } from '@point/shared';

import { IDS, meOf } from '../../test/pos-fixtures';
import { renderPos } from '../../test/pos-render';
import { useEmployeeAccess, useHasEmployeeCode } from './access';

// add-employee-documents task 1.4 / 1.5 — "`employee.documents` is a private special code …" (ADR-011 #4 ·
// ADR-012 A1-1): the web gate of Team › Employees counts a company-scope grant of the private code and
// ignores a branch-scope one.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees',
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(cleanup);

function Probe() {
  const rail = useHasEmployeeCode();
  const access = useEmployeeAccess();
  return <p data-testid="probe">{`${rail} ${access.any} ${access.create}`}</p>;
}

const grant = (code: string, scope: ScopeType) => ({
  code,
  scope_type: scope,
  branch_ids: scope === ScopeType.COMPANY ? [] : [IDS.B3],
});
const probe = (...grants: ReturnType<typeof grant>[]) => {
  renderPos(<Probe />, { me: meOf({ grants }) });
  return screen.getByTestId('probe').textContent;
};

describe('add-employee-documents · the employee gate counts a private code at company scope only', () => {
  it('employee.documents alone at company scope opens the menu and the screens', () => {
    expect(probe(grant('employee.documents', ScopeType.COMPANY))).toBe('true true false');
  });

  it('the same code at B3 does not', () => {
    expect(probe(grant('employee.documents', ScopeType.BRANCHES))).toBe('false false false');
  });

  it('employee.view at B3 plus employee.documents at company scope opens them', () => {
    expect(
      probe(
        grant('employee.view', ScopeType.BRANCHES),
        grant('employee.documents', ScopeType.COMPANY),
      ),
    ).toBe('true true false');
  });

  it('no employee code opens nothing', () => {
    expect(probe(grant('sale.create', ScopeType.BRANCHES))).toBe('false false false');
  });
});
