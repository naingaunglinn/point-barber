import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { ELIGIBILITY_SET_MAX_ITEMS } from '../constants/limits.js';
import {
  eligibilityMatrixQuerySchema as matrixQuery,
  eligibilityMatrixSchema,
  eligibilitySetRequestSchema as setRequest,
  eligibilitySetResponseSchema,
  employeeEligibilitiesQuerySchema as employeeQuery,
} from './eligibility.js';

// add-service-eligibility task 2.1 — the P2.ELG.01 – 03 schemas (API-ERR-03 · CG-API-03 · design D2) and
// the spec scenario they decide alone: "No items" (an empty `items` is a 400 `validation`).

/** The issues of a refused value as `<path>:<code>`. */
function fails(schema: z.ZodType, value: unknown): string[] {
  const result = schema.safeParse(value);
  if (result.success) throw new Error(`expected a failure for ${JSON.stringify(value)}`);
  return result.error.issues.map(({ code, path }) => `${path.join('.')}:${code}`);
}

const EMPLOYEE = '0199b2a4-6c00-7000-8000-000000000001';
const SERVICE = '0199b2a4-6c00-7000-8000-000000000002';
const BRANCH = '0199b2a4-6c00-7000-8000-000000000003';

describe('eligibilitySetRequestSchema (P2.ELG.02)', () => {
  it('accepts a tick with and without home_allowed, and an un-tick', () => {
    const body = {
      effective_from: '2026-10-05',
      items: [
        { employee_id: EMPLOYEE, service_id: SERVICE, eligible: true },
        { employee_id: EMPLOYEE, service_id: SERVICE, eligible: true, home_allowed: true },
        { employee_id: EMPLOYEE, service_id: SERVICE, eligible: false },
      ],
    };
    expect(setRequest.parse(body)).toStrictEqual(body);
  });

  it('Scenario: No items — an empty list fails on items', () => {
    expect(fails(setRequest, { effective_from: '2026-10-05', items: [] })).toStrictEqual([
      'items:too_small',
    ]);
  });

  it('accepts the bound and refuses one item more (CG-API-03)', () => {
    const item = { employee_id: EMPLOYEE, service_id: SERVICE, eligible: true };
    const items = (count: number) => Array.from({ length: count }, () => item);
    expect(
      setRequest.safeParse({
        effective_from: '2026-10-05',
        items: items(ELIGIBILITY_SET_MAX_ITEMS),
      }).success,
    ).toBe(true);
    expect(
      fails(setRequest, {
        effective_from: '2026-10-05',
        items: items(ELIGIBILITY_SET_MAX_ITEMS + 1),
      }),
    ).toStrictEqual(['items:too_big']);
  });

  it('refuses a missing eligible, a missing date and a date that is not a calendar date', () => {
    expect(
      fails(setRequest, {
        effective_from: '2026-10-05',
        items: [{ employee_id: EMPLOYEE, service_id: SERVICE }],
      }),
    ).toStrictEqual(['items.0.eligible:invalid_type']);
    expect(fails(setRequest, { items: [] })).toContain('effective_from:invalid_type');
    expect(
      fails(setRequest, {
        effective_from: '2026-02-30',
        items: [{ employee_id: EMPLOYEE, service_id: SERVICE, eligible: true }],
      }),
    ).toStrictEqual(['effective_from:invalid_format']);
  });

  it('refuses an id that is not a UUID', () => {
    expect(
      fails(setRequest, {
        effective_from: '2026-10-05',
        items: [{ employee_id: 'x', service_id: SERVICE, eligible: true }],
      }),
    ).toStrictEqual(['items.0.employee_id:invalid_format']);
  });
});

describe('the read queries (P2.ELG.01 / 03)', () => {
  it('the matrix query takes as_of, employee_id and service_id, all optional', () => {
    expect(matrixQuery.parse({})).toStrictEqual({});
    expect(
      matrixQuery.parse({ as_of: '2026-09-30', employee_id: EMPLOYEE, service_id: SERVICE }),
    ).toStrictEqual({ as_of: '2026-09-30', employee_id: EMPLOYEE, service_id: SERVICE });
    expect(fails(matrixQuery, { as_of: 'today' })).toStrictEqual(['as_of:invalid_format']);
  });

  it('the employee query reads include_history as true / false, default false', () => {
    expect(employeeQuery.parse({})).toStrictEqual({ include_history: false });
    expect(employeeQuery.parse({ include_history: 'true' })).toStrictEqual({
      include_history: true,
    });
    expect(fails(employeeQuery, { include_history: 'yes' })).toStrictEqual([
      'include_history:invalid_value',
    ]);
  });
});

describe('the answers', () => {
  const matrix = {
    branch_id: BRANCH,
    as_of: '2026-10-05',
    employees: [{ employee_id: EMPLOYEE, display_name: 'Ko Aung' }],
    services: [{ service_id: SERVICE, name_mm: 'ဆံပင်ညှပ်', name_en: 'Haircut' }],
    cells: [
      {
        employee_id: EMPLOYEE,
        branch_id: BRANCH,
        service_id: SERVICE,
        home_allowed: false,
        effective_from: '2026-09-01',
        effective_to: null,
      },
    ],
  };

  it('a matrix has a cell with an open end as null', () => {
    expect(eligibilityMatrixSchema.parse(matrix)).toStrictEqual(matrix);
  });

  it('the set answer adds warnings', () => {
    expect(eligibilitySetResponseSchema.parse({ ...matrix, warnings: [] })).toStrictEqual({
      ...matrix,
      warnings: [],
    });
    expect(fails(eligibilitySetResponseSchema, matrix)).toStrictEqual(['warnings:invalid_type']);
  });
});
