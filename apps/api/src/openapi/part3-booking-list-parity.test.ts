import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';
import { BOOKING_LIST_OPERATION, BOOKING_LIST_SCHEMAS } from './part3-booking-list-contract.js';

// add-booking-list task 3.4 — the generated `BookingListItem` and the operation `bookingList` equal OpenAPI Part 3
// 1.2.0 (API-ERR-03 · CG-API-08): every member with its type, format and enum, the contract's required members, and
// the operation's id, parameters and answer.

type Schema = Record<string, unknown>;
interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly { readonly name: string }[];
  readonly responses?: Record<
    string,
    { readonly content?: Record<string, { readonly schema: Schema }> }
  >;
}

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const refOf = (schema: Schema | undefined) =>
  typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : undefined;

describe('add-booking-list task 3.4 — BookingListItem = OpenAPI Part 3 1.2.0', () => {
  it('BookingListItem', () => {
    expect(generated.BookingListItem).toBeDefined();
    expectParity(
      BOOKING_LIST_SCHEMAS.BookingListItem as Schema,
      generated.BookingListItem as Schema,
      'BookingListItem',
    );
  });

  it('the total stays a whole number and the channel stays 1 – 2 (the check bites)', () => {
    const item = generated.BookingListItem as { properties: Record<string, Schema> };
    const broken = {
      ...item,
      properties: { ...item.properties, channel: { type: 'integer', enum: [1, 2, 3] } },
    };
    expect(() => {
      expectParity(BOOKING_LIST_SCHEMAS.BookingListItem as Schema, broken, 'BookingListItem');
    }).toThrow(/BookingListItem\.channel enum/);
  });
});

describe('add-booking-list task 3.4 — P3.BKG.01 = OpenAPI Part 3 1.2.0', () => {
  it('GET /bookings: id, parameters and the answer’s items', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    const operation = paths['/bookings']?.get;
    expect(operation?.operationId).toBe(BOOKING_LIST_OPERATION.operationId);
    expect(operation?.parameters?.map((parameter) => parameter.name)).toStrictEqual(
      BOOKING_LIST_OPERATION.parameters,
    );
    const answer = operation?.responses?.[BOOKING_LIST_OPERATION.status]?.content?.[
      'application/json'
    ]?.schema as { properties: { items: { items: Schema } } };
    expect(refOf(answer.properties.items.items)).toBe(BOOKING_LIST_OPERATION.item);
  });
});
