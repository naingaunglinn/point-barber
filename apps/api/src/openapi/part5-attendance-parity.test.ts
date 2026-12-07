import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';
import { ATTENDANCE_OPERATIONS, ATTENDANCE_SCHEMAS } from './part5-attendance-contract.js';

// add-attendance-clock task 1.5 — the generated AttendanceRecord, AttendanceStatus, AttendanceQr,
// ClockInRequest and ClockOutRequest equal OpenAPI Part 5 (API-ERR-03 · CG-API-08): every member with
// its type, format and enum, and the contract's required members. Part 5 writes a nullable object as
// `oneOf: [object, null]` and Zod as `anyOf`; both are read as one schema whose types include `null`.
// A request-body bound (`minLength`, `minimum`) lives in the Zod schemas and their tests, not here.

type Schema = Record<string, unknown>;

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;

interface Shape {
  readonly types: string[];
  readonly format?: string;
  readonly values?: unknown[];
  readonly properties?: Record<string, Schema>;
  readonly required: string[];
  readonly items?: Schema;
}

function shapeOf(schema: Schema): Shape {
  const union = (schema.oneOf ?? schema.anyOf) as Schema[] | undefined;
  if (union !== undefined) {
    const branches = union.map(shapeOf);
    const [value] = branches.filter((branch) => !branch.types.includes('null'));
    return {
      ...value,
      types: [...new Set(branches.flatMap((branch) => branch.types))].sort(),
      required: value?.required ?? [],
    };
  }
  const types = Array.isArray(schema.type)
    ? [...(schema.type as string[])].sort()
    : typeof schema.type === 'string'
      ? [schema.type]
      : [];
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

function expectParity(contractIn: Schema, generatedIn: Schema, path: string): void {
  const contract = shapeOf(contractIn);
  const actual = shapeOf(generatedIn);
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

describe('add-attendance-clock task 1.5 — the attendance schemas = OpenAPI Part 5', () => {
  it.each(Object.keys(ATTENDANCE_SCHEMAS))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(ATTENDANCE_SCHEMAS[name] as Schema, generated[name] as Schema, name);
  });

  it('a nullable member stays nullable (the check bites)', () => {
    const record = generated.AttendanceRecord as Schema;
    const broken = {
      ...record,
      properties: {
        ...(record.properties as Record<string, Schema>),
        clock_out_at: { type: 'string', format: 'date-time' },
      },
    };
    expect(() => {
      expectParity(ATTENDANCE_SCHEMAS.AttendanceRecord as Schema, broken, 'AttendanceRecord');
    }).toThrow(/AttendanceRecord\.clock_out_at type/);
  });

  it('lists the eighteen operations of P5.ATT.01 – 04, P5.QR.01 – 03, P5.ATR.01 – 09 and P5.EXC.01 – 02', () => {
    expect(Object.keys(ATTENDANCE_OPERATIONS).sort()).toStrictEqual([
      'get /attendance/evidence',
      'get /attendance/exceptions',
      'get /attendance/records',
      'get /attendance/records/{id}',
      'get /attendance/summary',
      'get /attendance/today',
      'get /branches/{id}/attendance-qr',
      'get /me/attendance',
      'get /me/attendance/status',
      'patch /attendance/records/{id}',
      'post /attendance/exceptions/{id}/resolve',
      'post /attendance/records',
      'post /attendance/records/{id}/clock-out',
      'post /attendance/records/{id}/void',
      'post /branches/{id}/attendance-qr',
      'post /branches/{id}/attendance-qr/revoke',
      'post /me/attendance/clock-in',
      'post /me/attendance/clock-out',
    ]);
  });

  it('the document holds the eighteen operations with their operation ids', () => {
    for (const [operation, operationId] of Object.entries(ATTENDANCE_OPERATIONS)) {
      const [method, path] = operation.split(' ') as [string, string];
      expect(paths[path]?.[method]?.operationId, operation).toBe(operationId);
    }
  });
});
