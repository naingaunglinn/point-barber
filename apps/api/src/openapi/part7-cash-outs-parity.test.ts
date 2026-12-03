import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';
import { CASH_OUT_OPERATIONS, CASH_OUT_SCHEMAS } from './part7-cash-outs-contract.js';

// add-cash-outs-returns task 2.2 — the generated CashOutCreate, CashOutUpdate, CashReturn, CashReturnCreate,
// CashOutListItem, CashOut and CashOutReduced equal OpenAPI Part 7 (API-ERR-03 · CG-API-08): every member with
// its type, format and enum, and the contract's required members. Part 5 writes a nullable object as
// `oneOf: [object, null]` and Zod as `anyOf`; both are read as one schema whose types include `null`.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;

interface Shape {
  readonly types: string[];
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
      ...value,
      types: [...new Set(branches.flatMap((branch) => branch.types))].sort(),
      required: value?.required ?? [],
    };
  }
  const types = Array.isArray(schema.type)
    ? [...(schema.type as string[])].sort()
    : typeof schema.type === 'string'
      ? [schema.type]
      : [];
  const values = ('const' in schema ? [schema.const] : (schema.enum as unknown[] | undefined))
    ?.filter((value) => value !== null)
    .sort();
  return {
    types,
    format: typeof schema.format === 'string' ? schema.format : undefined,
    values,
    properties: schema.properties as Record<string, Schema> | undefined,
    required: (schema.required as string[] | undefined) ?? [],
    items: schema.items as Schema | undefined,
  };
}

function expectParity(contractIn: Schema, generatedIn: Schema, path: string): void {
  const contract = shapeOf(contractIn);
  const actual = shapeOf(generatedIn);
  expect(actual.types, `${path} type`).toStrictEqual(contract.types);
  if (contract.format !== undefined) expect(actual.format, `${path} format`).toBe(contract.format);
  if (contract.values !== undefined)
    expect(actual.values, `${path} enum`).toStrictEqual(contract.values);
  if (contract.items !== undefined)
    expectParity(contract.items, actual.items as Schema, `${path}[]`);
  if (contract.properties === undefined) return;
  expect(actual.required, `${path} required`).toEqual(expect.arrayContaining(contract.required));
  const members = actual.properties ?? {};
  expect(Object.keys(members).sort(), `${path} members`).toStrictEqual(
    Object.keys(contract.properties).sort(),
  );
  for (const [name, member] of Object.entries(contract.properties))
    expectParity(member, members[name] as Schema, `${path}.${name}`);
}

describe('add-cash-outs-returns task 2.2 — the cash-out schemas = OpenAPI Part 7', () => {
  it.each(Object.keys(CASH_OUT_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(CASH_OUT_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const cashOut = generated.CashOut as Schema;
    const broken = {
      ...cashOut,
      properties: {
        ...(cashOut.properties as Record<string, Schema>),
        settled_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(CASH_OUT_SCHEMAS.CashOut as Schema, broken, 'CashOut');
    }).toThrow(/CashOut\.settled_at type/);
  });

  it('lists the nine operations of P7.CSO.01 – 06 and P7.CRT.01 – 03', () => {
    expect(Object.keys(CASH_OUT_OPERATIONS).sort()).toStrictEqual([
      'get /cash-outs',
      'get /cash-outs/to-be-returned',
      'get /cash-outs/{id}',
      'get /cash-returns',
      'patch /cash-outs/{id}',
      'post /cash-outs',
      'post /cash-outs/{id}/cancel',
      'post /cash-outs/{id}/returns',
      'post /cash-returns/{id}/cancel',
    ]);
  });
});
