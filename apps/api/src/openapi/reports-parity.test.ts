import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';

// add-reports-sales tasks 1.3 and 1.12 — the generated report shapes and routes equal OpenAPI Part 8 (API-ERR-03 ·
// P8.RPT.01 – .07), copied from point-sdd docs/api/openapi/part8-platform.yaml because CI does not check out
// point-sdd (members, types, formats, required lists, operation ids and the 200 response). This is the contract
// harness the later parts extend: a report part adds its row to ROUTES and, when it adds a schema, to SHAPES.

type Schema = Record<string, unknown>;
const doc = buildOpenApiDocument('0.1.0') as unknown as {
  components: { schemas: Record<string, Schema> };
  paths: Record<
    string,
    Record<string, { operationId: string; responses: Record<string, unknown> }>
  >;
};

const date = { type: 'string', format: 'date' };
const SHAPES: Record<string, Schema> = {
  ReportCatalogItem: {
    required: [
      'key',
      'number',
      'path',
      'code',
      'level',
      'default_preset',
      'filters',
      'details',
      'export_allowed',
    ],
    properties: {
      key: { type: 'string' },
      number: { type: 'integer' },
      path: { type: 'string' },
      code: { type: 'string' },
      level: { type: 'string', enum: ['branch', 'mixed', 'private'] },
      default_preset: { type: 'string', enum: ['today', 'this_month'] },
      filters: { type: 'array', items: { type: 'string' } },
      details: { type: 'array', items: { type: 'string' } },
      export_allowed: { type: 'boolean' },
    },
  },
  Metric: {
    required: ['key', 'value', 'unit', 'comparison'],
    properties: {
      key: { type: 'string' },
      value: { type: ['number', 'null'] },
      unit: { type: 'string', enum: ['money', 'count', 'percent', 'minutes', 'days', 'quantity'] },
      comparison: {
        oneOf: [
          {
            required: ['previous_value', 'change_percent', 'previous_from', 'previous_to'],
            properties: {
              previous_value: { type: ['number', 'null'] },
              change_percent: { type: ['number', 'null'] },
              previous_from: date,
              previous_to: date,
            },
          },
          { type: 'null' },
        ],
      },
    },
  },
  ReportTable: {
    required: ['key', 'columns', 'rows', 'totals', 'next_cursor'],
    properties: {
      key: { type: 'string' },
      columns: {
        type: 'array',
        items: {
          required: ['key', 'type', 'label_key'],
          properties: {
            key: { type: 'string' },
            type: {
              type: 'string',
              enum: [
                'string',
                'money',
                'count',
                'percent',
                'date',
                'datetime',
                'minutes',
                'quantity',
                'employee',
                'branch',
                'boolean',
              ],
            },
            label_key: { type: 'string' },
          },
        },
      },
      rows: { type: 'array', items: { type: 'object' } },
      totals: { type: ['object', 'null'] },
      next_cursor: { type: ['string', 'null'] },
      total_rows: { type: ['integer', 'null'] },
    },
  },
  ReportResult: {
    required: [
      'report_key',
      'period',
      'scope',
      'filters',
      'summary',
      'breakdowns',
      'detail',
      'flags',
      'notes',
    ],
    properties: {
      report_key: { type: 'string' },
      period: { required: ['from', 'to'], properties: { from: date, to: date } },
      scope: {
        required: ['level', 'branch_ids'],
        properties: {
          level: { type: 'string', enum: ['company', 'branches'] },
          branch_ids: { type: 'array', items: { type: 'string', format: 'uuid' } },
        },
      },
      filters: { type: 'object' },
      summary: { type: 'array' },
      breakdowns: { type: 'array' },
      detail: { oneOf: [{ type: 'object' }, { type: 'null' }] },
      flags: {
        type: 'array',
        items: {
          required: ['code', 'count'],
          properties: {
            code: { type: 'string' },
            count: { type: 'integer' },
            amount: { type: ['integer', 'null'] },
          },
        },
      },
      notes: {
        type: 'array',
        items: {
          required: ['code'],
          properties: { code: { type: 'string' }, params: { type: 'object' } },
        },
      },
      generated_at: { type: 'string', format: 'date-time' },
    },
  },
};

// The routes by change: add-reports-sales holds P8.RPT.01 – .06 (report ⑥, P8.RPT.07, joins with its part);
// add-reports-operations adds P8.RPT.08 – .11 (task 1.8) — each of its parts turns its report's cases on.
const ROUTES: Record<string, string> = {
  '/reports': 'reportCatalog',
  '/reports/sales': 'reportSales',
  '/reports/barber-performance': 'reportBarberPerformance',
  '/reports/payments': 'reportPayments',
  '/reports/discounts-refunds': 'reportDiscountsRefunds',
  '/reports/closing-cash': 'reportClosingCash',
  '/reports/commission-payroll': 'reportCommissionPayroll',
  '/reports/attendance-leave': 'reportAttendanceLeave',
  '/reports/bookings-customers': 'reportBookingsCustomers',
  '/reports/stock': 'reportStock',
};

// The query parameters of P8.RPT.08 – .11 (part8-platform.yaml): name → `type` of the schema, `array` with the item
// type and its enum where the contract has one.
const uuidList = { type: 'array', items: 'string/uuid' };
const PARAMETERS: Record<string, Record<string, unknown>> = {
  '/reports/commission-payroll': {
    from: 'string/date',
    to: 'string/date',
    branch_id: uuidList,
    employee_id: uuidList,
    detail: 'string',
    cursor: 'string',
    limit: 'integer',
  },
  '/reports/attendance-leave': {
    from: 'string/date',
    to: 'string/date',
    branch_id: uuidList,
    employee_id: uuidList,
    detail: 'string',
    cursor: 'string',
    limit: 'integer',
  },
  '/reports/bookings-customers': {
    from: 'string/date',
    to: 'string/date',
    branch_id: uuidList,
    compare: 'boolean',
    channel: { type: 'integer', enum: [1, 2] },
    booked_employee_id: uuidList,
    location_type: { type: 'integer', enum: [1, 2] },
    detail: 'string',
    sort: 'string',
    cursor: 'string',
    limit: 'integer',
  },
  '/reports/stock': {
    from: 'string/date',
    to: 'string/date',
    branch_id: uuidList,
    product_id: uuidList,
    category_id: uuidList,
    movement_type: { type: 'array', items: { type: 'integer', enum: [1, 2, 3, 4, 5, 6, 7, 8] } },
    detail: 'string',
    sort: 'string',
    cursor: 'string',
    limit: 'integer',
  },
};

interface Parameter {
  name: string;
  in: string;
  schema: { type: string; format?: string; enum?: unknown[]; items?: Parameter['schema'] };
}
const describeSchema = (schema: Parameter['schema']): unknown => {
  if (schema.type === 'array') {
    const items = schema.items as Parameter['schema'];
    return {
      type: 'array',
      items:
        items.enum === undefined
          ? `${items.type}/${items.format ?? ''}`.replace(/\/$/, '')
          : { type: items.type, enum: items.enum },
    };
  }
  if (schema.enum !== undefined) return { type: schema.type, enum: schema.enum };
  return `${schema.type}/${schema.format ?? ''}`.replace(/\/$/, '');
};

function shapeOf(schema: Schema): Schema {
  const union = (schema.oneOf ?? schema.anyOf) as Schema[] | undefined;
  if (union !== undefined) {
    const branches = union.map(shapeOf);
    const value = branches.find((branch) => !(branch.types as string[]).includes('null'));
    return {
      ...value,
      types: [...new Set(branches.flatMap((branch) => branch.types as string[]))].sort(),
    };
  }
  const types = ([] as unknown[]).concat(schema.type ?? (schema.properties ? 'object' : [])).sort();
  const values = ('const' in schema ? [schema.const] : (schema.enum as unknown[] | undefined))
    ?.filter((value) => value !== null)
    .sort();
  return { ...schema, types, values, required: schema.required ?? [] };
}

function expectParity(contractIn: Schema, generatedIn: Schema, path: string): void {
  const contract = shapeOf(contractIn);
  const actual = shapeOf(generatedIn);
  expect(actual.types, `${path} type`).toStrictEqual(contract.types);
  for (const key of ['format', 'values'])
    if (contract[key] !== undefined)
      expect(actual[key], `${path} ${key}`).toStrictEqual(contract[key]);
  if (contract.items !== undefined)
    expectParity(contract.items as Schema, actual.items as Schema, `${path}[]`);
  if (contract.properties === undefined) return;
  expect(actual.required, `${path} required`).toEqual(
    expect.arrayContaining(contract.required as string[]),
  );
  const expected = contract.properties as Record<string, Schema>;
  const members = (actual.properties ?? {}) as Record<string, Schema>;
  expect(Object.keys(members).sort(), `${path} members`).toStrictEqual(
    Object.keys(expected).sort(),
  );
  for (const [name, member] of Object.entries(expected))
    expectParity(member, members[name] as Schema, `${path}.${name}`);
}

describe('generated report schemas = OpenAPI Part 8 (add-reports-sales tasks 1.3 and 1.12)', () => {
  it.each(Object.keys(SHAPES))('%s', (name) => {
    expect(doc.components.schemas[name], name).toBeDefined();
    expectParity(SHAPES[name] as Schema, doc.components.schemas[name] as Schema, name);
  });
});

describe('generated report routes = OpenAPI Part 8 (P8.RPT.01 – .06)', () => {
  it.each(Object.entries(ROUTES))('GET %s is %s with a 200 response', (path, operationId) => {
    const operation = doc.paths[path]?.get;
    expect(operation?.operationId).toBe(operationId);
    expect(operation?.responses['200']).toBeDefined();
  });

  it('the catalogue answers { items } of ReportCatalogItem; a report answers ReportResult', () => {
    const catalogue = JSON.stringify(doc.paths['/reports']?.get?.responses['200']);
    expect(catalogue).toContain('#/components/schemas/ReportCatalogItem');
    for (const path of Object.keys(ROUTES).filter((route) => route !== '/reports')) {
      expect(JSON.stringify(doc.paths[path]?.get?.responses['200']), path).toContain(
        '#/components/schemas/ReportResult',
      );
    }
  });
});

describe('generated report parameters = OpenAPI Part 8 (P8.RPT.08 – .11)', () => {
  it.each(Object.entries(PARAMETERS))('GET %s takes exactly its parameters', (path, expected) => {
    const operation = doc.paths[path]?.get as unknown as { parameters: Parameter[] };
    const actual = Object.fromEntries(
      operation.parameters.map((parameter) => [parameter.name, describeSchema(parameter.schema)]),
    );
    expect(actual).toStrictEqual(expected);
    expect(operation.parameters.every((parameter) => parameter.in === 'query')).toBe(true);
  });

  it('the private report names its company-scope rule; the other three are branch data', () => {
    const permission = (path: string) =>
      (doc.paths[path]?.get as unknown as Record<string, unknown>)['x-permission'];
    expect(permission('/reports/commission-payroll')).toBe(
      'report_commission_payroll.view (private — company scope)',
    );
    expect(permission('/reports/stock')).toBe('report_stock.view (branch data)');
  });
});

// add-reports-sales task 4.5 — P8.RPT.03 (② Barber performance): the query parameters and the response of
// point-sdd docs/api/openapi/part8-platform.yaml `/reports/barber-performance` (copied: CI does not check out
// point-sdd). `cursor` and `limit` are the shared `Cursor` / `Limit` parameters of the contract.
describe('generated P8.RPT.03 = OpenAPI Part 8 /reports/barber-performance (task 4.5)', () => {
  type Parameter = { name: string; in: string; schema: Schema };
  const operation = (
    doc.paths['/reports/barber-performance']?.get as unknown as {
      parameters: Parameter[];
      responses: Record<string, unknown>;
    }
  ).parameters;
  const uuids = { type: 'array', items: { type: 'string', format: 'uuid' } };
  const CONTRACT: Record<string, Schema> = {
    from: date,
    to: date,
    branch_id: uuids,
    compare: { type: 'boolean' },
    employee_id: uuids,
    detail: { type: 'string', enum: ['visits'] },
    sort: { type: 'string' },
    cursor: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  };

  it('takes exactly the contract query parameters', () => {
    expect(operation.map((parameter) => parameter.name).sort()).toStrictEqual(
      Object.keys(CONTRACT).sort(),
    );
    expect(operation.every((parameter) => parameter.in === 'query')).toBe(true);
  });

  it.each(Object.entries(CONTRACT))('parameter %s has the contract type', (name, schema) => {
    const generated = operation.find((parameter) => parameter.name === name)?.schema as Schema;
    expectParity(schema, generated, name);
    for (const bound of ['minimum', 'maximum'])
      if (schema[bound] !== undefined)
        expect(generated[bound], `${name} ${bound}`).toBe(schema[bound]);
  });
});

// add-reports-sales tasks 5.2 and 5.5 — P8.RPT.04 (③ Payments) and P8.RPT.05 (④ Discounts & refunds): the query
// parameters of point-sdd docs/api/openapi/part8-platform.yaml `/reports/payments` and `/reports/discounts-refunds`
// (copied: CI does not check out point-sdd).
describe.each([
  [
    '/reports/payments',
    'P8.RPT.04',
    {
      compare: { type: 'boolean' },
      payment_method_id: { type: 'array', items: { type: 'string', format: 'uuid' } },
      verified: { type: 'boolean' },
      collected_by_employee_id: { type: 'array', items: { type: 'string', format: 'uuid' } },
      detail: { type: 'string', enum: ['payments'] },
    },
  ],
  [
    '/reports/discounts-refunds',
    'P8.RPT.05',
    {
      compare: { type: 'boolean' },
      discount_code_id: { type: 'array', items: { type: 'string', format: 'uuid' } },
      employee_id: { type: 'array', items: { type: 'string', format: 'uuid' } },
      detail: { type: 'string', enum: ['refunds', 'requests', 'adjustments'] },
    },
  ],
] as const)('generated %s (%s) = OpenAPI Part 8 query parameters', (path, _id, own) => {
  type Parameter = { name: string; in: string; schema: Schema };
  const parameters = (doc.paths[path]?.get as unknown as { parameters: Parameter[] }).parameters;
  const uuids = { type: 'array', items: { type: 'string', format: 'uuid' } };
  const CONTRACT: Record<string, Schema> = {
    from: date,
    to: date,
    branch_id: uuids,
    ...own,
    sort: { type: 'string' },
    cursor: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  };

  it('takes exactly the contract query parameters', () => {
    expect(parameters.map((parameter) => parameter.name).sort()).toStrictEqual(
      Object.keys(CONTRACT).sort(),
    );
    expect(parameters.every((parameter) => parameter.in === 'query')).toBe(true);
  });

  it.each(Object.entries(CONTRACT))('parameter %s has the contract type', (name, schema) => {
    const generated = parameters.find((parameter) => parameter.name === name)?.schema as Schema;
    expectParity(schema, generated, name);
    for (const bound of ['minimum', 'maximum'])
      if (schema[bound] !== undefined)
        expect(generated[bound], `${name} ${bound}`).toBe(schema[bound]);
  });
});

// add-reports-sales task 3.8 — P8.RPT.02 (① Sales summary): the query parameters of point-sdd docs/api/openapi/
// part8-platform.yaml `/reports/sales` (copied: CI does not check out point-sdd). `cursor` and `limit` are the shared
// `Cursor` / `Limit` parameters of the contract.
describe('generated P8.RPT.02 = OpenAPI Part 8 /reports/sales (task 3.8)', () => {
  type Parameter = { name: string; in: string; schema: Schema };
  const operation = (
    doc.paths['/reports/sales']?.get as unknown as {
      parameters: Parameter[];
      responses: Record<string, unknown>;
    }
  ).parameters;
  const uuids = { type: 'array', items: { type: 'string', format: 'uuid' } };
  const CONTRACT: Record<string, Schema> = {
    from: date,
    to: date,
    branch_id: uuids,
    compare: { type: 'boolean' },
    category_id: uuids,
    service_id: uuids,
    product_id: uuids,
    line_type: { type: 'array', items: { type: 'integer', enum: [1, 2, 3] } },
    group_by: {
      type: 'string',
      enum: ['day', 'week', 'month', 'branch', 'category', 'service', 'product'],
    },
    detail: { type: 'string', enum: ['sales'] },
    sort: { type: 'string' },
    cursor: { type: 'string' },
    limit: { type: 'integer', minimum: 1, maximum: 100 },
  };

  it('takes exactly the contract query parameters', () => {
    expect(operation.map((parameter) => parameter.name).sort()).toStrictEqual(
      Object.keys(CONTRACT).sort(),
    );
    expect(operation.every((parameter) => parameter.in === 'query')).toBe(true);
  });

  it.each(Object.entries(CONTRACT))('parameter %s has the contract type', (name, schema) => {
    const generated = operation.find((parameter) => parameter.name === name)?.schema as Schema;
    expectParity(schema, generated, name);
    for (const bound of ['minimum', 'maximum'])
      if (schema[bound] !== undefined)
        expect(generated[bound], `${name} ${bound}`).toBe(schema[bound]);
  });

  it('answers 200 ReportResult', () => {
    expect(JSON.stringify(doc.paths['/reports/sales']?.get?.responses['200'])).toContain(
      '#/components/schemas/ReportResult',
    );
  });
});
