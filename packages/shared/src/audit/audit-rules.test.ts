import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  PAY_AUDIT_ACTION_PREFIXES,
  PAY_AUDIT_ENTITY_TYPES,
  PRIVATE_AUDIT_RULES,
  AUDIT_REDACTED_KEYS,
  AUDIT_REDACTED_KEY_SUFFIX,
} from './audit-rules.js';
import { PERMISSIONS } from '../permissions/catalogue.js';

// add-audit-log-screen task 1.3 — design D3 · D5 · reading 1 · risk R2: the 14 pay tables of DB Part 5 v1.2 and the
// 5 action prefixes are present, and every table of the pay group exists in the schema.
const SCHEMA = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../../../db/schema.prisma'),
  'utf8',
);

describe('add-audit-log-screen · audit · PRIVATE_AUDIT_RULES', () => {
  it('names the 14 pay tables of DB Part 5 v1.2 (reading 1)', () => {
    expect([...PAY_AUDIT_ENTITY_TYPES].sort()).toStrictEqual([
      'commission_plan_tiers',
      'commission_plans',
      'commission_result_lines',
      'commission_results',
      'employee_commission_plans',
      'employee_receivable_repayments',
      'employee_receivables',
      'employee_salaries',
      'payroll_attendance_items',
      'payroll_entries',
      'payroll_entry_branch_allocations',
      'payroll_line_categories',
      'payroll_lines',
      'payroll_runs',
    ]);
    expect(PAY_AUDIT_ENTITY_TYPES).toHaveLength(14);
  });

  it('every pay table exists in the database schema', () => {
    for (const table of PAY_AUDIT_ENTITY_TYPES) {
      expect(SCHEMA, table).toContain(`model ${table} {`);
    }
  });

  it('names the five pay action prefixes', () => {
    expect([...PAY_AUDIT_ACTION_PREFIXES]).toStrictEqual([
      'payroll.',
      'payroll_category.',
      'commission.',
      'salary.',
      'receivable.',
    ]);
  });

  it('puts every class behind a key; the staff advance has two, the others one', () => {
    expect(PRIVATE_AUDIT_RULES.pay.anyOf).toStrictEqual(['payroll.view']);
    expect(PRIVATE_AUDIT_RULES.payExpenses.anyOf).toStrictEqual(['payroll.view']);
    expect(PRIVATE_AUDIT_RULES.staffAdvance.anyOf).toStrictEqual([
      'payroll.view',
      'receivable.issue',
    ]);
    expect(PRIVATE_AUDIT_RULES.employeeDocuments.anyOf).toStrictEqual(['employee.documents']);
  });

  it('uses only keys that are permission codes or are not in the catalogue yet (fail closed — reading 2)', () => {
    const codes = new Set<string>(PERMISSIONS.map((entry) => entry.code));
    const keys = Object.values(PRIVATE_AUDIT_RULES).flatMap((rule) => [...rule.anyOf]);
    expect(keys.filter((key) => codes.has(key)).sort()).toStrictEqual(
      [
        'employee.documents',
        'payroll.view',
        'payroll.view',
        'payroll.view',
        'receivable.issue',
      ].sort(),
    );
  });
});

describe('add-audit-log-screen · audit · AUDIT_REDACTED_KEYS', () => {
  it('is the union of P8-RULE-06 and the write-time deny list (reading 3), plus the _secret suffix', () => {
    expect([...AUDIT_REDACTED_KEYS].sort()).toStrictEqual(
      [
        'authorization_code',
        'code_hash',
        'google_sub',
        'google_subject',
        'id_token',
        'manage_token_hash',
        'token',
        'token_hash',
      ].sort(),
    );
    expect(AUDIT_REDACTED_KEY_SUFFIX).toBe('_secret');
  });
});
