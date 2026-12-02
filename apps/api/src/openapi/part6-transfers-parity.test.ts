import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { TRANSFER_OPERATIONS, TRANSFER_SCHEMAS } from './part6-transfers-contract.js';

// add-stock-transfers task 4.6 — the generated transfer schemas and the nine operations equal OpenAPI Part 6
// 1.2.0 (API-ERR-03 · CG-API-08): every member with its type, format and enum, the contract's required members, and
// for each operation its id, parameters, request body and success answer.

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

describe('add-stock-transfers task 4.6 — the transfer schemas = OpenAPI Part 6 1.2.0', () => {
  it.each(Object.keys(TRANSFER_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(TRANSFER_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const transfer = generated.StockTransfer as Schema;
    const broken = {
      ...transfer,
      properties: {
        ...(transfer.properties as Record<string, Schema>),
        received_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(TRANSFER_SCHEMAS.StockTransfer as Schema, broken, 'StockTransfer');
    }).toThrow(/StockTransfer\.received_at type/);
  });
});

describe('add-stock-transfers task 4.6 — P6.TRF.01 – 09 = OpenAPI Part 6 1.2.0', () => {
  it('the nine operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    expect(Object.keys(TRANSFER_OPERATIONS)).toHaveLength(9);
    for (const [key, contract] of Object.entries(TRANSFER_OPERATIONS)) {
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
