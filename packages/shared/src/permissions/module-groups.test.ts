import { describe, expect, it } from 'vitest';

import { PERMISSIONS } from './catalogue.js';
import {
  PERMISSION_FALLBACK_GROUP,
  PERMISSION_GROUPS,
  PERMISSION_MODULE_GROUPS,
  assertEveryModuleMapped,
  groupOf,
} from './module-groups.js';

// add-role-permission-matrix task 1.4 — PERMISSION_MODULE_GROUPS (design D9 · owner RM8).

// The 53 modules of API Parts 1 – 8 (AD-PERM-06), by the group of design D9.
const D9: Record<string, readonly string[]> = {
  calendar: ['booking'],
  sales: ['visit', 'sale', 'payment', 'discount'],
  customers: ['customer'],
  team: ['employee', 'role', 'schedule', 'leave', 'attendance', 'attendance_qr'],
  money: ['closing', 'cashout', 'expense', 'income', 'pnl', 'payroll', 'commission', 'receivable'],
  stock: ['product', 'supplier', 'stock', 'purchase', 'transfer'],
  reports: [
    'report_sales',
    'report_barber_performance',
    'report_payments',
    'report_discounts_refunds',
    'report_closing_cash',
    'report_commission_payroll',
    'report_attendance_leave',
    'report_bookings_customers',
    'report_stock',
  ],
  website: ['website'],
  settings: [
    'company',
    'branch',
    'settings',
    'service',
    'price',
    'eligibility',
    'payment_method',
    'booking_cancel_reason',
    'leave_type',
    'cashout_reason',
    'finance_category',
    'payroll_category',
    'stock_adjustment_reason',
    'notification',
    'import',
    'backup',
    'audit',
    'data',
  ],
};

describe('PERMISSION_MODULE_GROUPS', () => {
  it('maps the 53 modules of API Parts 1 – 8, each to the group of design D9', () => {
    const expected = Object.entries(D9).flatMap(([group, modules]) =>
      modules.map((module) => [module, group] as const),
    );
    expect(expected).toHaveLength(53);
    expect(Object.entries(PERMISSION_MODULE_GROUPS).sort()).toStrictEqual([...expected].sort());
  });

  it('uses only the nine groups of AD-NAV-02', () => {
    expect(PERMISSION_GROUPS).toHaveLength(9);
    for (const group of Object.values(PERMISSION_MODULE_GROUPS)) {
      expect(PERMISSION_GROUPS).toContain(group);
    }
  });

  it('has an entry for every module of permissions.json', () => {
    const modules = [...new Set(PERMISSIONS.map((entry) => entry.module))];
    expect(() => {
      assertEveryModuleMapped(modules);
    }).not.toThrow();
  });

  it('an unmapped module fails with its name', () => {
    expect(() => {
      assertEveryModuleMapped(['employee', 'spa_treatment', 'role']);
    }).toThrow(/spa_treatment/);
  });

  it('groupOf of an unknown module returns the fallback group, Settings', () => {
    expect(PERMISSION_FALLBACK_GROUP).toBe('settings');
    expect(groupOf('spa_treatment')).toBe(PERMISSION_FALLBACK_GROUP);
    expect(groupOf('constructor')).toBe(PERMISSION_FALLBACK_GROUP);
    expect(groupOf('role')).toBe('team');
    expect(groupOf('booking')).toBe('calendar');
    expect(groupOf('data')).toBe('settings');
  });
});
