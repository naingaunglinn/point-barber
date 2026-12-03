import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';

// add-global-search task 2.6 — `globalSearch` and its four result items equal OpenAPI Part 1 1.12.0 (API
// Part 1 v1.12 — owner GS-A / GS-C / GS-D = A; API-ERR-03 · CG-API-08). Part 1 lives in point-sdd, which CI
// does not check out, so the members are copied here from docs/api/openapi/part1-foundation.yaml
// components.schemas CustomerSearchHit / BookingSearchHit / SaleSearchHit / SearchHit and paths./search.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };

const PART1: Record<string, Schema> = {
  CustomerSearchHit: {
    type: 'object',
    required: ['id', 'name', 'phone', 'status'],
    properties: {
      id: uuid,
      name: { type: 'string' },
      phone: { type: 'string' },
      status: { type: 'integer', enum: [0, 1] },
    },
  },
  BookingSearchHit: {
    type: 'object',
    required: ['id', 'starts_at', 'branch_id', 'customer_name', 'booked_employee_id', 'status'],
    properties: {
      id: uuid,
      starts_at: dateTime,
      branch_id: uuid,
      customer_name: { type: 'string' },
      booked_employee_id: uuid,
      status: { type: 'integer', enum: [0, 1, 2, 3] },
    },
  },
  SaleSearchHit: {
    type: 'object',
    required: ['id', 'receipt_number', 'finished_at', 'branch_id', 'total_amount'],
    properties: {
      id: uuid,
      receipt_number: { type: 'string' },
      finished_at: dateTime,
      branch_id: uuid,
      total_amount: { type: 'integer' },
    },
  },
  SearchHit: {
    type: 'object',
    required: ['id', 'type', 'title'],
    properties: {
      id: uuid,
      type: { type: 'string', enum: ['customer', 'booking', 'sale', 'employee'] },
      title: { type: 'string' },
      subtitle: { type: ['string', 'null'] },
      branch_id: { type: ['string', 'null'], format: 'uuid' },
      link_path: { type: 'string' },
    },
  },
};

interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly (Schema & { readonly name: string; readonly schema: Schema })[];
  readonly responses?: Record<
    string,
    { readonly content?: Record<string, { readonly schema: Schema }> }
  >;
}

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const operation = ((document.paths as Record<string, Record<string, Operation>>)['/search'] ?? {})
  .get;

describe('add-global-search task 2.6 — the search items = OpenAPI Part 1 1.12.0', () => {
  it.each(Object.keys(PART1))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PART1[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const hit = generated.SearchHit as Schema;
    const broken = {
      ...hit,
      properties: {
        ...(hit.properties as Record<string, Schema>),
        subtitle: { type: 'string' },
      },
    };
    expect(() => {
      expectParity(PART1.SearchHit as Schema, broken, 'SearchHit');
    }).toThrow(/SearchHit\.subtitle type/);
  });
});

describe('add-global-search task 2.6 — P1.SYS.04 = OpenAPI Part 1 1.12.0', () => {
  it('the operation: id, the two query bounds and the four groups of the answer', () => {
    expect(operation?.operationId).toBe('globalSearch');
    const byName = Object.fromEntries((operation?.parameters ?? []).map((p) => [p.name, p]));
    expect(byName.q?.schema).toMatchObject({ type: 'string', minLength: 2, maxLength: 100 });
    expect(byName.q?.required).toBe(true);
    expect(byName.limit?.schema).toMatchObject({
      type: 'integer',
      minimum: 1,
      maximum: 10,
      default: 5,
    });
    const answer = operation?.responses?.['200']?.content?.['application/json']?.schema as Schema;
    expect(answer.required).toStrictEqual(['customers', 'bookings', 'sales', 'employees']);
    expect(
      Object.entries(answer.properties as Record<string, { items: { $ref: string } }>).map(
        ([name, group]) => [name, group.items.$ref.split('/').pop()],
      ),
    ).toStrictEqual([
      ['customers', 'CustomerSearchHit'],
      ['bookings', 'BookingSearchHit'],
      ['sales', 'SaleSearchHit'],
      ['employees', 'SearchHit'],
    ]);
  });
});
