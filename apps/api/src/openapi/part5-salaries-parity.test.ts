import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';

// add-salaries-pay-tab task 1.5 — the generated SalaryCreate, ReasonBody, AllocationSharesRequest,
// PayrollCategoryCreate and PayrollCategoryUpdate equal OpenAPI Part 5 (API-ERR-03 · CG-API-03): every
// member with its type, format, enum and bounds, and the contract's required members. Copied on
// 30/Nov/2026 from point-sdd docs/api/openapi/part5-commission-payroll-attendance.yaml (components
// `SalaryCreate`, `ReasonBody`, `AllocationSharesRequest`, `PayrollCategoryCreate`,
// `PayrollCategoryUpdate`) because CI does not check out point-sdd. `SalaryEnd` joins only after the
// locked OpenAPI edit (proposal edit 2) is on main. The contract writes a nullable member as
// `type: [x, 'null']` or `oneOf: [x, null]` and Zod as `anyOf`; both are read as one schema whose
// types include `null`. The contract writes no `maximum` for an amount (Zod adds the safe-integer one),
// so a bound is compared only when the contract states it.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const BOUNDS = ['minimum', 'maximum', 'exclusiveMinimum', 'minLength', 'maxLength', 'minItems'];

const CONTRACT: Record<string, Schema> = {
  SalaryCreate: {
    required: ['basic_salary_amount', 'effective_from'],
    properties: {
      basic_salary_amount: { type: 'integer', minimum: 0 },
      effective_from: { type: 'string', format: 'date' },
      note: { type: ['string', 'null'], maxLength: 1000 },
    },
  },
  ReasonBody: {
    required: ['reason'],
    properties: { reason: { type: 'string', minLength: 1, maxLength: 1000 } },
  },
  AllocationSharesRequest: {
    required: ['shares'],
    properties: {
      shares: {
        oneOf: [
          {
            type: 'array',
            minItems: 1,
            items: {
              required: ['branch_id', 'percent'],
              properties: {
                branch_id: uuid,
                percent: { type: 'number', exclusiveMinimum: 0, maximum: 100 },
              },
            },
          },
          { type: 'null' },
        ],
      },
    },
  },
  PayrollCategoryCreate: {
    required: ['name_mm', 'kind'],
    properties: {
      name_mm: { type: 'string', minLength: 1, maxLength: 150 },
      name_en: { type: ['string', 'null'], maxLength: 150 },
      kind: { type: 'integer', enum: [1, 2] },
      sort_order: { type: 'integer' },
    },
  },
  PayrollCategoryUpdate: {
    required: ['expected_updated_at'],
    properties: {
      name_mm: { type: 'string', minLength: 1, maxLength: 150 },
      name_en: { type: ['string', 'null'], maxLength: 150 },
      status: { type: 'integer', enum: [0, 1] },
      sort_order: { type: 'integer' },
      expected_updated_at: { type: 'string', format: 'date-time' },
    },
  },
};

const generated = (buildOpenApiDocument('0.1.0').components as { schemas: Record<string, Schema> })
  .schemas;

interface Shape {
  readonly types: string[];
  readonly bounds: Record<string, unknown>;
  readonly format?: string;
  readonly values?: unknown[];
  readonly properties?: Record<string, Schema>;
  readonly required: string[];
  readonly items?: Schema;
}

function shapeOf(schema: Schema): Shape {
  const union = (schema.oneOf ?? schema.anyOf) as Schema[] | undefined;
  if (union !== undefined) {
    const branches = union.map(shapeOf);
    const [value] = branches.filter((branch) => !branch.types.includes('null'));
    return {
      ...(value as Shape),
      types: [...new Set(branches.flatMap((branch) => branch.types))].sort(),
      required: value?.required ?? [],
    };
  }
  const types = Array.isArray(schema.type)
    ? [...(schema.type as string[])].sort()
    : typeof schema.type === 'string'
      ? [schema.type]
      : [];
  return {
    types,
    bounds: Object.fromEntries(BOUNDS.filter((key) => key in schema).map((k) => [k, schema[k]])),
    format: typeof schema.format === 'string' ? schema.format : undefined,
    values: (schema.enum as unknown[] | undefined)?.slice().sort(),
    properties: schema.properties as Record<string, Schema> | undefined,
    required: (schema.required as string[] | undefined) ?? [],
    items: schema.items as Schema | undefined,
  };
}

function expectParity(contractIn: Schema, generatedIn: Schema, path: string): void {
  const contract = shapeOf(contractIn);
  const actual = shapeOf(generatedIn);
  if (contract.types.length > 0) expect(actual.types, `${path} type`).toStrictEqual(contract.types);
  for (const [bound, value] of Object.entries(contract.bounds))
    expect(actual.bounds[bound], `${path} ${bound}`).toBe(value);
  if (contract.format !== undefined) expect(actual.format, `${path} format`).toBe(contract.format);
  if (contract.values !== undefined)
    expect(actual.values, `${path} enum`).toStrictEqual(contract.values);
  if (contract.items !== undefined)
    expectParity(contract.items, actual.items as Schema, `${path}[]`);
  if (contract.properties === undefined) return;
  expect(actual.required.slice().sort(), `${path} required`).toStrictEqual(
    contract.required.slice().sort(),
  );
  const members = actual.properties ?? {};
  expect(Object.keys(members).sort(), `${path} members`).toStrictEqual(
    Object.keys(contract.properties).sort(),
  );
  for (const [name, member] of Object.entries(contract.properties))
    expectParity(member, members[name] as Schema, `${path}.${name}`);
}

describe('add-salaries-pay-tab task 1.5 — the salary and category request schemas = OpenAPI Part 5', () => {
  it.each(Object.keys(CONTRACT))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(CONTRACT[name] as Schema, generated[name] as Schema, name);
  });

  it('a changed bound is caught (the check bites)', () => {
    const broken = {
      ...(generated.ReasonBody as Schema),
      properties: { reason: { type: 'string', minLength: 1, maxLength: 999 } },
    };
    expect(() => {
      expectParity(CONTRACT.ReasonBody as Schema, broken, 'ReasonBody');
    }).toThrow(/ReasonBody\.reason maxLength/);
  });

  it('SalaryEnd is not in the document until the locked OpenAPI edit is on main', () => {
    expect(generated.SalaryEnd).toBeUndefined();
  });
});
