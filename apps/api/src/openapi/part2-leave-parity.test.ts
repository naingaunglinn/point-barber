import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { LEAVE_OPERATIONS, LEAVE_SCHEMAS } from './part2-leave-contract.js';

// add-leave-requests task 1.5 — the five leave schemas and the nine operations P2.LV.01 – 09 equal OpenAPI Part 2
// 1.6.0 (API-ERR-03 · CG-API-08 · owner LR6): every member with its type, format and enum, the contract's required
// members, and for each operation its id, parameters, request body and success answer.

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

describe('add-leave-requests task 1.5 — the leave schemas = OpenAPI Part 2 1.6.0', () => {
  it.each(Object.keys(LEAVE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(LEAVE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('Leave carries the names of its type and employee (LR6) and the check bites when one goes', () => {
    const leave = generated.Leave as Schema;
    const properties = leave.properties as Record<string, Schema>;
    expect(Object.keys(properties)).toEqual(expect.arrayContaining(['leave_type', 'employee']));
    const { employee: _employee, ...rest } = properties;
    expect(() => {
      expectParity(LEAVE_SCHEMAS.Leave as Schema, { ...leave, properties: rest }, 'Leave');
    }).toThrow(/Leave members/);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const leave = generated.Leave as Schema;
    const broken = {
      ...leave,
      properties: {
        ...(leave.properties as Record<string, Schema>),
        decided_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(LEAVE_SCHEMAS.Leave as Schema, broken, 'Leave');
    }).toThrow(/Leave\.decided_at type/);
  });
});

describe('add-leave-requests task 1.5 — P2.LV.01 – 09 = OpenAPI Part 2 1.6.0', () => {
  it('the nine operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    expect(Object.keys(LEAVE_OPERATIONS)).toHaveLength(9);
    for (const [key, contract] of Object.entries(LEAVE_OPERATIONS)) {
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
