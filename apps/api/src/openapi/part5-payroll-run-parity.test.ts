import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { PAYROLL_RUN_OPERATIONS, PAYROLL_RUN_SCHEMAS } from './part5-payroll-run-contract.js';

// add-payroll-runs task 1.11 — the generated payroll run schemas equal OpenAPI Part 5 (API-ERR-03 ·
// CG-API-08): every member with its type, format and enum, and the contract's required members.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;

describe('add-payroll-runs task 1.11 — the payroll run schemas = OpenAPI Part 5', () => {
  it.each(Object.keys(PAYROLL_RUN_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PAYROLL_RUN_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const run = generated.PayrollRun as Schema;
    const broken = {
      ...run,
      properties: {
        ...(run.properties as Record<string, Schema>),
        calculated_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(PAYROLL_RUN_SCHEMAS.PayrollRun as Schema, broken, 'PayrollRun');
    }).toThrow(/PayrollRun\.calculated_at type/);
  });

  it('lists the eleven operations of P5.RUN.01 – 10 and 15', () => {
    expect(Object.keys(PAYROLL_RUN_OPERATIONS)).toHaveLength(11);
    expect(Object.values(PAYROLL_RUN_OPERATIONS).sort()).toStrictEqual([
      'payrollEntryGet',
      'payrollEntryList',
      'payrollItemOverride',
      'payrollLineAdd',
      'payrollLineRemove',
      'payrollLineUpdate',
      'payrollRunCalculate',
      'payrollRunCancel',
      'payrollRunCreate',
      'payrollRunGet',
      'payrollRunList',
    ]);
  });

  // The eleven paths are added with the controllers: A2b holds P5.RUN.01 – 03 and 15, A4 adds calculate (entries and the
  // review writes follow); each later part adds its operations to the table below.
  it.each([
    ['get /payroll-runs', 'payrollRunList'],
    ['post /payroll-runs', 'payrollRunCreate'],
    ['get /payroll-runs/{id}', 'payrollRunGet'],
    ['post /payroll-runs/{id}/calculate', 'payrollRunCalculate'],
    ['post /payroll-runs/{id}/cancel', 'payrollRunCancel'],
  ])('the document holds %s with the operation id %s', (key, operationId) => {
    expect(PAYROLL_RUN_OPERATIONS[key]).toBe(operationId);
    const [method = '', path = ''] = key.split(' ');
    const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths[path]?.[method]?.operationId).toBe(operationId);
  });

  it.todo('the document holds the other six paths with their operation ids (A5 – A6)');
});
