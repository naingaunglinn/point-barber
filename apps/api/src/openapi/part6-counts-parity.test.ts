import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { COUNT_OPERATIONS, COUNT_SCHEMAS } from './part6-counts-contract.js';
import { buildOpenApiDocument } from './document.js';

// add-stock-counts task 4.5 — the generated count schemas and the eight operations equal OpenAPI Part 6 1.2.0
// (API-ERR-03 · CG-API-08): every member with its type, format and enum, the contract's required members, and for
// each operation its id, parameters, request body and success answer.

type Schema = Record<string, unknown>;
interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly { readonly name: string }[];
  readonly requestBody?: { readonly content: Record<string, { readonly schema: Schema }> };
  readonly responses?: Record<
    string,
    { readonly content?: Record<string, { readonly schema: Schema }> }
  >;
}

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const refOf = (schema: Schema | undefined) =>
  typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : undefined;

describe('add-stock-counts task 4.5 — the count schemas = OpenAPI Part 6 1.2.0', () => {
  it.each(Object.keys(COUNT_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(COUNT_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('the blind members stay nullable (the check bites)', () => {
    const count = generated.StockCount as Schema;
    const item = (generated.StockCount as { properties: { items: { items: Schema } } }).properties
      .items.items;
    const broken = {
      ...count,
      properties: {
        ...(count.properties as Record<string, Schema>),
        items: {
          type: 'array',
          items: {
            ...item,
            properties: {
              ...(item.properties as Record<string, Schema>),
              expected_quantity: { type: 'integer' },
            },
          },
        },
      },
    };
    expect(() => {
      expectParity(COUNT_SCHEMAS.StockCount as Schema, broken, 'StockCount');
    }).toThrow(/StockCount\.items\[\]\.expected_quantity type/);
  });
});

describe('add-stock-counts task 4.5 — P6.CNT.01 – 08 = OpenAPI Part 6 1.2.0', () => {
  it('the eight operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    expect(Object.keys(COUNT_OPERATIONS)).toHaveLength(8);
    for (const [key, contract] of Object.entries(COUNT_OPERATIONS)) {
      const [method = '', path = ''] = key.split(' ');
      const operation = paths[path]?.[method];
      expect(operation?.operationId, key).toBe(contract.operationId);
      expect(operation?.parameters?.map((parameter) => parameter.name) ?? [], key).toStrictEqual(
        contract.parameters,
      );
      expect(refOf(operation?.requestBody?.content['application/json']?.schema), key).toBe(
        contract.body,
      );
      const answer = operation?.responses?.[contract.status];
      expect(answer, key).toBeDefined();
      if (contract.answer !== undefined)
        expect(refOf(answer?.content?.['application/json']?.schema), key).toBe(contract.answer);
    }
  });
});
