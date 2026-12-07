import { describe, expect, it } from 'vitest';

import {
  type EmployeeTab,
  type EmployeeTabContext,
  createEmployeeTabRegistry,
  useEmployeeTabs,
} from './registry';

// add-employee-management task 10.1 — the tab registry of the employee page (spec "The employee page has the
// tabs the caller may use" · "The registry" · design D12 / "Shared pieces"): tabs sorted by `order` with
// fractions allowed, `visible` asked with the grants and the employee's id, user and active branches, and a
// duplicate `key` that throws.
const B1 = '0199a3f2-0000-7000-8001-0000000000b1';
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';

const NOTHING = () => null;
const tab = (
  key: string,
  order: number,
  visible: EmployeeTab['visible'] = () => true,
): EmployeeTab => ({
  key,
  labelKey: `employee.tab.${key}`,
  order,
  visible,
  content: NOTHING,
});
const context = (branchIds: readonly string[]): EmployeeTabContext => ({
  can: () => true,
  employee: { id: 'employee-1', user_id: 'user-1', branch_ids: branchIds },
});

describe('The employee tab registry', () => {
  it('returns the visible tabs sorted by order, fractions allowed (AD-EMP-02: Attendance 5.5 between Schedule 5 and Pay 6)', () => {
    const registry = createEmployeeTabRegistry();
    for (const [key, order] of [
      ['access', 8],
      ['pay', 6],
      ['attendance', 5.5],
      ['profile', 1],
      ['schedule', 5],
      ['branches', 2],
    ] as const) {
      registry.register(tab(key, order));
    }
    expect(registry.tabs(context([B3])).map((t) => t.key)).toStrictEqual([
      'profile',
      'branches',
      'schedule',
      'attendance',
      'pay',
      'access',
    ]);
  });

  it('Scenario: The registry — a tab with order 5 whose `visible` wants B3 sits between Services and Pay, only for employees of B3', () => {
    const registry = createEmployeeTabRegistry();
    registry.register(tab('services', 4));
    registry.register(tab('pay', 6));
    registry.register(tab('later', 5, ({ employee }) => employee.branch_ids.includes(B3)));
    expect(registry.tabs(context([B3])).map((t) => t.key)).toStrictEqual([
      'services',
      'later',
      'pay',
    ]);
    expect(registry.tabs(context([B1])).map((t) => t.key)).toStrictEqual(['services', 'pay']);
  });

  it('asks `visible` with the grants and the employee ({ can, employee: { id, user_id, branch_ids } })', () => {
    const registry = createEmployeeTabRegistry();
    const seen: EmployeeTabContext[] = [];
    registry.register(
      tab('probe', 1, (given) => {
        seen.push(given);
        return false;
      }),
    );
    const given = context([B3]);
    expect(registry.tabs(given)).toStrictEqual([]);
    expect(seen).toStrictEqual([given]);
  });

  it('registering the same key twice throws, and the first tab stays', () => {
    const registry = createEmployeeTabRegistry();
    registry.register(tab('profile', 1));
    expect(() => registry.register(tab('profile', 3))).toThrow('"profile" is registered twice');
    expect(registry.tabs(context([])).map((t) => t.order)).toStrictEqual([1]);
  });

  it('keeps the order of registration for equal orders, and registries do not share tabs', () => {
    const one = createEmployeeTabRegistry();
    const other = createEmployeeTabRegistry();
    one.register(tab('b', 2));
    one.register(tab('a', 2));
    expect(one.tabs(context([])).map((t) => t.key)).toStrictEqual(['b', 'a']);
    expect(other.tabs(context([]))).toStrictEqual([]);
  });

  it('useEmployeeTabs reads the registry it is given', () => {
    const registry = createEmployeeTabRegistry();
    registry.register(tab('profile', 1));
    expect(useEmployeeTabs(context([]), registry).map((t) => t.key)).toStrictEqual(['profile']);
  });
});
