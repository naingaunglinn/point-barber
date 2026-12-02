import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';
import { PART2_4_SCHEMAS } from './part2-4-contract.js';
import { CLOSING_SCHEMAS, CLOSING_STUBS } from './part7-closing-contract.js';

// add-daily-closing task 1.5 — the generated ClosingDraft, ClosingClose, DailyClosing, ClosingListItem,
// VerificationItem, OpenSale and CashRefundLine equal OpenAPI Part 7 v1.2 (API-ERR-03 · CG-API-08):
// every member with its type, format and enum, and the contract's required members. The contract
// writes a nullable object as `oneOf: [object, null]` and Zod as `anyOf`; both are read as one schema
// whose types include `null`. The Part 4 `PaymentListItem` (task 1.6) is in part2-4-parity.test.ts.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const contractRefs: Record<string, Schema> = {
  ...CLOSING_SCHEMAS,
  ...CLOSING_STUBS,
  Warning: PART2_4_SCHEMAS.Warning as Schema,
};

interface Shape {
  readonly types: string[];
  readonly format?: string;
  readonly values?: unknown[];
  readonly properties?: Record<string, Schema>;
  readonly required: string[];
  readonly items?: Schema;
}

function shapeOf(schema: Schema): Shape {
  if (typeof schema.$ref === 'string') {
    return shapeOf(contractRefs[schema.$ref.split('/').pop() as string] as Schema);
  }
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
  // A stand-in (`CLOSING_STUBS`) has no members; the generated record carries none either.
  expect(Object.keys(members).sort(), `${path} members`).toStrictEqual(
    Object.keys(contract.properties).sort(),
  );
  for (const [name, member] of Object.entries(contract.properties))
    expectParity(member, members[name] as Schema, `${path}.${name}`);
}

describe('add-daily-closing task 1.5 — the closing schemas = OpenAPI Part 7 v1.2', () => {
  it.each(Object.keys(CLOSING_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(CLOSING_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const closing = generated.DailyClosing as Schema;
    const broken = {
      ...closing,
      properties: {
        ...(closing.properties as Record<string, Schema>),
        counted_cash_amount: { type: 'integer' },
      },
    };
    expect(() => {
      expectParity(CLOSING_SCHEMAS.DailyClosing as Schema, broken, 'DailyClosing');
    }).toThrow(/DailyClosing\.counted_cash_amount type/);
  });

  it('the three movement lists are stand-ins for the schemas of #67 and #70', () => {
    expect(Object.keys(CLOSING_STUBS).sort()).toStrictEqual([
      'CashOutListItem',
      'CashReturn',
      'ManualIncomeListItem',
    ]);
  });
});
