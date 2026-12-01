import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { RECEIVABLE_OPERATIONS, RECEIVABLE_SCHEMAS } from './part5-receivables-contract.js';

// add-receivables task 1.6 — the generated Receivable, ReceivableCreate, ReceivableUpdate,
// RepaymentCreate and OutstandingItem equal OpenAPI Part 5 (API-ERR-03 · CG-API-08): every member with
// its type, format and enum, and the contract's required members. Part 5 writes a nullable object as
// `oneOf: [object, null]` and Zod as `anyOf`; both are read as one schema whose types include `null`.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;

describe('add-receivables task 1.6 — the receivable schemas = OpenAPI Part 5', () => {
  it.each(Object.keys(RECEIVABLE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(RECEIVABLE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const receivable = generated.Receivable as Schema;
    const broken = {
      ...receivable,
      properties: {
        ...(receivable.properties as Record<string, Schema>),
        installment_amount: { type: 'integer' },
      },
    };
    expect(() => {
      expectParity(RECEIVABLE_SCHEMAS.Receivable as Schema, broken, 'Receivable');
    }).toThrow(/Receivable\.installment_amount type/);
  });

  it('lists the eight operations of P5.RCV.01 – 08', () => {
    expect(Object.keys(RECEIVABLE_OPERATIONS).sort()).toStrictEqual([
      'get /me/receivables',
      'get /payroll/outstanding',
      'get /receivables',
      'get /receivables/{id}',
      'patch /receivables/{id}',
      'post /receivables',
      'post /receivables/{id}/cancel',
      'post /receivables/{id}/repayments',
    ]);
  });

  // The eight paths are added with the controllers (A2 – A5, A7); each of those parts turns its
  // operations into assertions of the document's `paths`.
  it.todo('the document holds the eight paths with their operation ids');
});
