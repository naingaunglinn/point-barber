import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { COMMISSION_OPERATIONS, COMMISSION_SCHEMAS } from './part5-commission-contract.js';

// add-commission-plans task 1.6 — the generated CommissionPlan, CommissionPlanCreate, CommissionPlanUpdate,
// CommissionPlanNewVersion, PlanAssignment, PlanAssignmentCreate, PlanAssignmentUpdate and
// CommissionPreviewItem equal OpenAPI Part 5 (API-ERR-03 · CG-API-08): every member with its type,
// format and enum, and the contract's required members.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;

describe('add-commission-plans task 1.6 — the commission schemas = OpenAPI Part 5', () => {
  it.each(Object.keys(COMMISSION_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(COMMISSION_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const assignment = generated.PlanAssignment as Schema;
    const broken = {
      ...assignment,
      properties: {
        ...(assignment.properties as Record<string, Schema>),
        effective_to: { type: 'string', format: 'date' },
      },
    };
    expect(() => {
      expectParity(COMMISSION_SCHEMAS.PlanAssignment as Schema, broken, 'PlanAssignment');
    }).toThrow(/PlanAssignment\.effective_to type/);
  });

  it('lists the twelve operations of P5.COM.01 - 07, P5.CPA.01 - 04 and P5.CMS.01, and P5.CMS.02', () => {
    expect(Object.values(COMMISSION_OPERATIONS).sort()).toStrictEqual([
      'commissionPlanArchive',
      'commissionPlanCreate',
      'commissionPlanGet',
      'commissionPlanList',
      'commissionPlanNewVersion',
      'commissionPlanRestore',
      'commissionPlanUpdate',
      'commissionPreview',
      'myEarnings',
      'planAssignmentCreate',
      'planAssignmentList',
      'planAssignmentUpdate',
      'planAssignmentWithdraw',
    ]);
  });

  // The twelve paths are added with the controllers (A2 – A6); each of those parts adds its operations here.
  const BUILT = [
    'get /commission-plans',
    'post /commission-plans',
    'patch /commission-plans/{id}',
    'post /commission-plans/{id}/new-version',
    'post /commission-plans/{id}/archive',
    'post /commission-plans/{id}/restore',
    'get /me/earnings',
  ];

  it.each(BUILT)('the document holds %s with its operation id', (key) => {
    const [method, path] = key.split(' ') as [string, string];
    const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths[path]?.[method]?.operationId).toBe(COMMISSION_OPERATIONS[key]);
  });

  it.todo('the document holds the other six paths with their operation ids');
});
