import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { PURCHASE_OPERATIONS, PURCHASE_SCHEMAS } from './part6-purchases-contract.js';

// add-purchases task 4.8 — the generated purchase schemas and the eight purchase operations and the supplier picker
// equal OpenAPI Part 6 1.2.0 (API-ERR-03 · CG-API-08): every member with its type, format and enum, the contract's
// required members, and for each operation its id, parameters, request body and success answer.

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

describe('add-purchases task 4.8 — the purchase schemas = OpenAPI Part 6 1.2.0', () => {
  it.each(Object.keys(PURCHASE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PURCHASE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const purchase = generated.Purchase as Schema;
    const broken = {
      ...purchase,
      properties: {
        ...(purchase.properties as Record<string, Schema>),
        posted_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(PURCHASE_SCHEMAS.Purchase as Schema, broken, 'Purchase');
    }).toThrow(/Purchase\.posted_at type/);
  });
});

describe('add-purchases task 4.8 — P6.PUR.01 – 08 and P6.SUP.02 = OpenAPI Part 6 1.2.0', () => {
  it('the nine operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    expect(Object.keys(PURCHASE_OPERATIONS)).toHaveLength(9);
    for (const [key, contract] of Object.entries(PURCHASE_OPERATIONS)) {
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
