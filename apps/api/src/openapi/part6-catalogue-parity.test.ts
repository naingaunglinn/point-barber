import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { CATALOGUE_OPERATIONS, CATALOGUE_SCHEMAS } from './part6-catalogue-contract.js';

// add-product-catalogue task 6.4 — the generated catalogue schemas and the 23 operations of the product
// categories, products, suppliers and stock adjustment reasons equal OpenAPI Part 6 (API-ERR-03 · CG-API-08 ·
// design D2 / D12): every member with its type, format and enum, the contract's required members, and for each
// operation its id, parameters, request body and success answer. The two pickers (`/products/picker`,
// `/suppliers/picker`) are the contract of add-stock-levels-usage and add-purchases and are not in this list.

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

describe('add-product-catalogue task 6.4 — the catalogue schemas = OpenAPI Part 6', () => {
  it.each(Object.keys(CATALOGUE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(CATALOGUE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const category = generated.ProductCategory as Schema;
    const broken = {
      ...category,
      properties: {
        ...(category.properties as Record<string, Schema>),
        archived_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(CATALOGUE_SCHEMAS.ProductCategory as Schema, broken, 'ProductCategory');
    }).toThrow(/ProductCategory\.archived_at type/);
  });
});

describe('add-product-catalogue task 6.4 — the 23 operations = OpenAPI Part 6', () => {
  it('id, parameters, body and answer of each; no picker path', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    expect(Object.keys(CATALOGUE_OPERATIONS)).toHaveLength(23);
    for (const [key, contract] of Object.entries(CATALOGUE_OPERATIONS)) {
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

  it('has no product picker path (it comes with add-stock-levels-usage)', () => {
    expect(Object.keys(document.paths as object)).not.toContain('/products/picker');
  });
});
