import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { WEBSITE_OPERATIONS, WEBSITE_SCHEMAS } from './part8-website-contract.js';
import { buildOpenApiDocument } from './document.js';

// add-website-management task 6.6 — the generated website schemas and the twelve operations of P8.WEB.01 – 12
// equal OpenAPI Part 8 (API-ERR-03 · CG-API-08): every member with its type, format and enum, the contract's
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

describe('add-website-management task 6.6 — the website schemas = OpenAPI Part 8', () => {
  it.each(Object.keys(WEBSITE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(WEBSITE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a missing member is caught (the check bites)', () => {
    const content = generated.SiteContent as { properties: Record<string, Schema> };
    const { show_prices: _removed, ...rest } = content.properties;
    const broken = { ...content, properties: rest };
    expect(() => {
      expectParity(WEBSITE_SCHEMAS.SiteContent as Schema, broken, 'SiteContent');
    }).toThrow(/SiteContent members/);
  });
});

describe('add-website-management task 6.6 — P8.WEB.01 – 12 = OpenAPI Part 8', () => {
  it('the twelve operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    expect(Object.keys(WEBSITE_OPERATIONS)).toHaveLength(12);
    for (const [key, contract] of Object.entries(WEBSITE_OPERATIONS)) {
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
