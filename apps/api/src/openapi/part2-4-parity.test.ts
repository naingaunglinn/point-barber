import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';
import {
  DISCOUNT_CODE_OPERATIONS,
  DISCOUNT_CODE_SCHEMAS,
  LEAVE_TYPE_OPERATIONS,
  LEAVE_TYPE_SCHEMAS,
  PART2_4_SCHEMAS,
  PRICE_OVERRIDE_OPERATIONS,
  PRICE_OVERRIDE_SCHEMAS,
} from './part2-4-contract.js';

// add-walkin-visit-checkout task 2.5 — the generated response schemas of tasks 2.2 – 2.4 equal the
// Part 2 / 3 / 4 OpenAPI schemas (API-ERR-03): every member with its type, format and enum, the
// contract's required members, and no member the contract does not have. Part 4 writes a nullable
// object as `oneOf: [object, null]` and Zod as `anyOf`; both are read as one schema whose types
// include `null`.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;

interface Shape {
  readonly types: string[];
  readonly format?: string;
  readonly values?: unknown[];
  readonly properties?: Record<string, Schema>;
  readonly required: string[];
  readonly items?: Schema;
}

/** One schema read through `$ref`, `allOf` and `oneOf` / `anyOf` (a nullable value). */
function shapeOf(schema: Schema, components: Record<string, Schema>): Shape {
  if (typeof schema.$ref === 'string') {
    const target = components[schema.$ref.split('/').pop() as string];
    if (target === undefined) throw new Error(`unresolved ${schema.$ref}`);
    return shapeOf(target, components);
  }
  const union = (schema.oneOf ?? schema.anyOf) as Schema[] | undefined;
  if (union !== undefined) {
    const branches = union.map((branch) => shapeOf(branch, components));
    // add-customer-management task 1.7 — a union of objects on a tag (TimelineEntry on `type`) is read
    // as the one object Part 3 writes: every branch's members, each the union of its schemas, and
    // required where every branch requires it.
    const objects = branches.filter((branch) => branch.properties !== undefined);
    if (objects.length > 1) {
      const names = [...new Set(objects.flatMap((branch) => Object.keys(branch.properties ?? {})))];
      const properties: Record<string, Schema> = {};
      for (const name of names) {
        const members: Schema[] = [];
        for (const branch of objects) {
          const member = branch.properties?.[name];
          if (member !== undefined) members.push(member);
        }
        const [only] = members;
        properties[name] = members.length === 1 && only !== undefined ? only : { anyOf: members };
      }
      return {
        types: ['object'],
        required: names.filter((name) => objects.every((branch) => branch.required.includes(name))),
        properties,
      };
    }
    const values = branches.flatMap((branch) => branch.values ?? []);
    const [value] = branches.filter((branch) => !branch.types.includes('null'));
    return {
      ...value,
      types: [...new Set(branches.flatMap((branch) => branch.types))].sort(),
      values: values.length === 0 ? undefined : values.sort(),
      required: value?.required ?? [],
    };
  }
  if (Array.isArray(schema.allOf)) {
    const parts = (schema.allOf as Schema[]).map((part) => shapeOf(part, components));
    return {
      types: ['object'],
      required: parts.flatMap((part) => part.required),
      properties: Object.assign({}, ...parts.map((part) => part.properties ?? {})) as Record<
        string,
        Schema
      >,
    };
  }
  const types = Array.isArray(schema.type)
    ? [...(schema.type as string[])].sort()
    : typeof schema.type === 'string'
      ? [schema.type]
      : [];
  // `enum`, or `const` — Zod writes a one-value enum as `const`.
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

// add-discount-codes task 1.6 — LS4 (owner 20/Nov/2026, API Part 4 v1.8): `SaleDiscount.discount_type` and
// `rounded_to_amount` are nullable. The contract copy still has them non-null until v1.8 is on `main`, so
// the comparison reads that one component with the two members nullable; every other member is as copied.
const SALE_DISCOUNT = PART2_4_SCHEMAS.SaleDiscount as Schema;
const CONTRACT: Record<string, Schema> = {
  ...PART2_4_SCHEMAS,
  SaleDiscount: {
    ...SALE_DISCOUNT,
    properties: {
      ...(SALE_DISCOUNT.properties as Record<string, Schema>),
      discount_type: { type: ['integer', 'null'], enum: [1, 2] },
      rounded_to_amount: { type: ['integer', 'null'] },
    },
  },
};

function expectParity(contractIn: Schema, generatedIn: Schema, path: string): void {
  const contract = shapeOf(contractIn, CONTRACT);
  const actual = shapeOf(generatedIn, generated);
  expect(actual.types, `${path} type`).toStrictEqual(contract.types);
  if (contract.format !== undefined) expect(actual.format, `${path} format`).toBe(contract.format);
  if (contract.values !== undefined)
    expect(actual.values, `${path} enum`).toStrictEqual(contract.values);
  if (contract.items !== undefined)
    expectParity(contract.items, actual.items as Schema, `${path}[]`);
  if (contract.properties === undefined) return;

  expect(actual.required, `${path} required`).toEqual(expect.arrayContaining(contract.required));
  const members = actual.properties ?? {};
  expect(Object.keys(members).sort(), `${path} members`).toStrictEqual(
    Object.keys(contract.properties).sort(),
  );
  for (const [name, member] of Object.entries(contract.properties))
    expectParity(member, members[name] as Schema, `${path}.${name}`);
}

/**
 * add-service-catalogue task 2.1 — contract members this code does not build yet, so the request
 * schemas strip them (proposal "Parts of locked contracts that are absent" · design D13 / D14): the
 * service image (task group 9, after add-attachments-upload).
 */
const ABSENT: Record<string, readonly string[]> = {
  ServiceCreate: ['image_attachment_id'],
  ServiceUpdate: ['image_attachment_id'],
};

/** The contract schema `name` without its ABSENT members. */
function contractOf(name: string): Schema {
  const contract = CONTRACT[name] as Schema;
  const absent = ABSENT[name] ?? [];
  if (absent.length === 0) return contract;
  const properties = Object.entries(contract.properties as Record<string, Schema>).filter(
    ([member]) => !absent.includes(member),
  );
  return { ...contract, properties: Object.fromEntries(properties) };
}

describe('generated response schemas = OpenAPI Part 2 / 3 / 4 (add-walkin-visit-checkout task 2.5)', () => {
  it.each(Object.keys(PART2_4_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(contractOf(name), generated[name] as Schema, name);
  });

  it.todo(
    'SaleDiscount = the OpenAPI copy itself — GATED on LS4 (API Part 4 v1.8 on main; add-discount-codes 1.6)',
  );

  it('a nullable member stays nullable and a required one required (the check bites)', () => {
    const sale = generated.Sale as Schema;
    const broken = {
      ...sale,
      properties: { ...(sale.properties as Record<string, Schema>), visit_id: { type: 'string' } },
    };
    expect(() => {
      expectParity(PART2_4_SCHEMAS.Sale as Schema, broken, 'Sale');
    }).toThrow(/Sale\.visit_id type/);
  });
});

// add-leave-types task 1.6 — P2.LVT.01 – 04: the three leave-type schemas and the four operations equal
// OpenAPI Part 2 v1.6. LT1 only describes `LeaveTypeCreate.sort_order` (omitted = last), so no schema
// changes with it.
interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly { readonly name: string }[];
  readonly requestBody?: { readonly content: Record<string, { readonly schema: Schema }> };
  readonly responses?: Record<
    string,
    { readonly content?: Record<string, { readonly schema: Schema }> }
  >;
}

describe('add-leave-types · LeaveType* and P2.LVT.01 – 04 = OpenAPI Part 2 v1.6 (LT1: sort_order omitted = last, no schema change)', () => {
  it.each(Object.keys(LEAVE_TYPE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(LEAVE_TYPE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('the four operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    const refOf = (schema: Schema | undefined) =>
      typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : undefined;
    for (const [key, contract] of Object.entries(LEAVE_TYPE_OPERATIONS)) {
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

describe('add-customer-management task 1.7 — the customer schemas = OpenAPI Part 3 v1.2', () => {
  it.each(['CustomerCreate', 'CustomerUpdate'])(
    '%s — members, types and exactly the required list of Part 3',
    (name) => {
      const actual = generated[name] as Schema;
      expect([...((actual.required as string[] | undefined) ?? [])].sort(), name).toStrictEqual(
        [...((PART2_4_SCHEMAS[name]?.required as string[] | undefined) ?? [])].sort(),
      );
    },
  );

  it('a timeline entry of one type is still checked member by member (the check bites)', () => {
    const entry = generated.TimelineEntry as Schema;
    const [booking, ...others] = entry.oneOf as Schema[];
    const broken = {
      oneOf: [
        {
          ...booking,
          properties: {
            ...(booking?.properties as Record<string, Schema>),
            at: { type: 'integer' },
          },
        },
        ...others,
      ],
    };
    expect(() => {
      expectParity(PART2_4_SCHEMAS.TimelineEntry as Schema, broken, 'TimelineEntry');
    }).toThrow(/TimelineEntry\.at type/);
  });
});

// add-discount-codes task 2.13 — P4.DSC.01 – 07 and P4.SAL.08 / 09: the four code schemas, the apply body
// and the nine operations equal OpenAPI Part 4 (API-ERR-03).
describe('add-discount-codes · DiscountCode* and the nine P4 operations = OpenAPI Part 4', () => {
  it.each(Object.keys(DISCOUNT_CODE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(DISCOUNT_CODE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('the nine operations: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    const refOf = (schema: Schema | undefined) =>
      typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : undefined;
    for (const [key, contract] of Object.entries(DISCOUNT_CODE_OPERATIONS)) {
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

// add-price-override task 1.2 — P4.SAL.07: the request body and the operation equal OpenAPI Part 4 (API-ERR-03).
describe('add-price-override · PriceOverrideRequest and saleItemPriceOverride = OpenAPI Part 4', () => {
  it.each(Object.keys(PRICE_OVERRIDE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PRICE_OVERRIDE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('the operation: id, parameters, body and answer', () => {
    const paths = document.paths as Record<string, Record<string, Operation>>;
    const refOf = (schema: Schema | undefined) =>
      typeof schema?.$ref === 'string' ? schema.$ref.split('/').pop() : undefined;
    for (const [key, contract] of Object.entries(PRICE_OVERRIDE_OPERATIONS)) {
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

// add-schedule-patterns A4 — the one shared `Warning` carries the optional `items` (owner decision
// 26/Nov/2026, point-sdd #40): `shift_kept_attendance` lists `{ shift_id, shift_date }` items.
describe('the shared Warning carries optional items', () => {
  const warning = generated.Warning as Schema;

  it('items is an optional array of objects in the generated schema and in the contract', () => {
    for (const schema of [warning, PART2_4_SCHEMAS.Warning as Schema]) {
      const properties = schema.properties as Record<string, Schema>;
      expect(properties.items).toMatchObject({ type: 'array', items: { type: 'object' } });
      expect(schema.required).toStrictEqual(['code']);
    }
  });

  it('the check bites when the generated Warning loses items', () => {
    const { items: _items, ...rest } = warning.properties as Record<string, Schema>;
    expect(() => {
      expectParity(PART2_4_SCHEMAS.Warning as Schema, { ...warning, properties: rest }, 'Warning');
    }).toThrow(/Warning members/);
  });
});
