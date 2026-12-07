import { RoleStatus, ScopeType } from '@point/shared';
import { describe, expect, it, vi } from 'vitest';

import { type AssignmentRow, GrantSet } from '../../../common/access/grant-set.js';
import type { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { GlobalSearch } from './global-search.js';
import { SearchPorts } from './search-ports.js';

// add-global-search task 2.2 — which groups the caller's codes open and what each port is asked for
// (design D1 · D-SRC-01 · owner GS-D · P3-RULE-11). The integration tests of the groups
// (`search-groups.int.test.ts`, `search-reach.int.test.ts`) read real rows; here the ports are recorded.

const B1 = '0199a3f2-0000-7000-800b-0000000000b1';
const B3 = '0199a3f2-0000-7000-800b-0000000000b3';
const EMPLOYEE = '0199a3f2-0000-7000-800b-0000000000e4';
const DB: Tx = Object.create(null);

const row = (code: string, scope: 'company' | readonly string[]): AssignmentRow => ({
  code,
  module: code.split('.')[0] ?? '',
  scope_type: scope === 'company' ? ScopeType.COMPANY : ScopeType.BRANCHES,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: RoleStatus.ACTIVE,
  branch_ids: scope === 'company' ? [] : scope,
});
const grantsOf = (...rows: AssignmentRow[]) =>
  GrantSet.build(
    {
      assignments: rows,
      branches: [{ branch_id: B3, effective_from: '2026-01-01', effective_to: null }],
    },
    '2026-10-05',
  );

/** The Barber seed (Part 3 §7 · Part 4 §9): no `sale.view`, no `employee.*`. */
const BARBER = [
  row('customer.view', [B3]),
  row('customer.create', [B3]),
  row('booking.view', [B3]),
  row('sale.create', [B3]),
  row('sale.late_entry', [B3]),
];

function setup() {
  const customers = vi.fn();
  const bookings = vi.fn();
  const sales = vi.fn();
  const employees = vi.fn();
  const ports = new SearchPorts();
  ports.useCustomers({
    find: (...args) => {
      customers(...args);
      return Promise.resolve([]);
    },
  });
  ports.useBookings({
    find: (...args) => {
      bookings(...args);
      return Promise.resolve([]);
    },
  });
  ports.useSales({
    find: (...args) => {
      sales(...args);
      return Promise.resolve([]);
    },
  });
  ports.useEmployees({
    find: (...args) => {
      employees(...args);
      return Promise.resolve([]);
    },
  });
  // 06:00 on Tuesday 06/Oct/2026 in Myanmar, still Monday 23:30 UTC.
  const clock: Clock = { now: () => new Date('2026-10-05T23:30:00Z') };
  return { customers, bookings, sales, employees, search: new GlobalSearch(ports, clock) };
}
const query = { q: 'su', limit: 5 };

describe('GlobalSearch.run — "A caller gets only the groups their codes open"', () => {
  it('Scenario: The Barber seed asks customers and bookings only — never sales', async () => {
    const t = setup();
    const result = await t.search.run(
      DB,
      { grants: grantsOf(...BARBER), employeeId: EMPLOYEE },
      query,
    );
    expect(result).toStrictEqual({ customers: [], bookings: [], sales: [], employees: [] });
    expect([t.customers.mock.calls.length, t.bookings.mock.calls.length]).toStrictEqual([1, 1]);
    expect(t.sales).not.toHaveBeenCalled();
    expect(t.employees).not.toHaveBeenCalled();
  });

  it('Scenario: sale.view, not any sale code, opens the sales group — at its own branches', async () => {
    const t = setup();
    await t.search.run(
      DB,
      { grants: grantsOf(row('sale.view', [B1])), employeeId: undefined },
      query,
    );
    expect(t.sales).toHaveBeenCalledWith(DB, 'su', [B1], 5);
    expect(t.customers).not.toHaveBeenCalled();
  });

  it('Scenario: A company-scope sale.view reads every branch', async () => {
    const t = setup();
    await t.search.run(
      DB,
      { grants: grantsOf(row('sale.view', 'company')), employeeId: undefined },
      query,
    );
    expect(t.sales).toHaveBeenCalledWith(DB, 'su', 'all', 5);
  });

  it('Scenario: A booking code reads the branches of the codes; the caller’s own id is not added', async () => {
    const t = setup();
    await t.search.run(DB, { grants: grantsOf(...BARBER), employeeId: EMPLOYEE }, query);
    expect(t.bookings.mock.calls[0]?.[2]).toStrictEqual({ branches: [B3] });
  });

  it('Scenario: Without a booking code the caller’s own bookings; without an employee, none', async () => {
    const own = setup();
    await own.search.run(
      DB,
      { grants: grantsOf(row('customer.view', [B3])), employeeId: EMPLOYEE },
      query,
    );
    expect(own.bookings.mock.calls[0]?.[2]).toStrictEqual({ ownEmployeeId: EMPLOYEE });
    const none = setup();
    await none.search.run(
      DB,
      { grants: grantsOf(row('customer.view', [B3])), employeeId: undefined },
      query,
    );
    expect(none.bookings).not.toHaveBeenCalled();
  });

  it('Scenario: A role without codes asks no customers; today is the Myanmar date, 06/Oct', async () => {
    const t = setup();
    await t.search.run(DB, { grants: grantsOf(), employeeId: EMPLOYEE }, query);
    expect(t.customers).not.toHaveBeenCalled();
    expect(t.bookings.mock.calls[0]?.[3]).toBe('2026-10-06');
  });

  it('Scenario: The limit goes to every port unchanged', async () => {
    const t = setup();
    await t.search.run(
      DB,
      {
        grants: grantsOf(...BARBER, row('sale.view', [B3]), row('employee.view', [B3])),
        employeeId: EMPLOYEE,
      },
      { q: 'su', limit: 1 },
    );
    expect([
      t.customers.mock.calls[0]?.[3],
      t.bookings.mock.calls[0]?.[4],
      t.sales.mock.calls[0]?.[3],
      t.employees.mock.calls[0]?.[3],
    ]).toStrictEqual([1, 1, 1, 1]);
  });
});

describe('GlobalSearch.run — "The employees group finds the employees the caller’s Employees screen shows" (GS-A)', () => {
  it('Scenario: Any employee code opens the group, at the branches of the employee codes', async () => {
    const t = setup();
    await t.search.run(
      DB,
      { grants: grantsOf(row('employee.view', [B3])), employeeId: undefined },
      query,
    );
    expect(t.employees).toHaveBeenCalledWith(DB, 'su', [B3], 5);
  });

  it('Scenario: Another employee code than view opens it too — employee.update at company scope reads all', async () => {
    const t = setup();
    await t.search.run(
      DB,
      { grants: grantsOf(row('employee.update', 'company')), employeeId: undefined },
      query,
    );
    expect(t.employees).toHaveBeenCalledWith(DB, 'su', 'all', 5);
  });

  it('Scenario: The text goes to the group as typed, trimmed — not as a parsed customer query', async () => {
    const t = setup();
    await t.search.run(
      DB,
      { grants: grantsOf(row('employee.view', [B3])), employeeId: undefined },
      { q: '7712 3456', limit: 5 },
    );
    expect(t.employees).toHaveBeenCalledWith(DB, '7712 3456', [B3], 5);
  });

  it('Scenario: A caller without an employee code asks no employees', async () => {
    const t = setup();
    await t.search.run(
      DB,
      { grants: grantsOf(row('customer.view', [B3])), employeeId: EMPLOYEE },
      query,
    );
    expect(t.employees).not.toHaveBeenCalled();
  });
});
