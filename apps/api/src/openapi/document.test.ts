import 'reflect-metadata';

import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, MODULE_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { describe, expect, it } from 'vitest';

import { AppModule } from '../app.module.js';
import { buildOpenApiDocument } from './document.js';

// Task 4.20 — the generated Problem and SystemStatus schemas have the required members and types of
// Part 1 (API-ERR-03 · design D5). Part 1 lives in point-sdd, which CI does not check out, so its
// members are copied here from point-sdd docs/api/openapi/part1-foundation.yaml (v1.6.0,
// components.schemas.Problem / SystemStatus). The full comparison (`openapi:check`) is
// add-ci-guard-rails.

type Schema = Record<string, unknown>;
interface Member {
  readonly types: string[];
  readonly format?: string;
}

const PART1 = {
  Problem: {
    required: ['title', 'status', 'code', 'request_id'],
    members: {
      type: { types: ['string'], format: 'uri' },
      title: { types: ['string'] },
      status: { types: ['integer'] },
      code: { types: ['string'] },
      detail: { types: ['string'] },
      errors: { types: ['array'] },
      request_id: { types: ['string'], format: 'uuid' },
      context: { types: ['object'] },
    } as Record<string, Member>,
  },
  SystemStatus: {
    required: ['maintenance', 'version', 'server_time'],
    members: {
      maintenance: { types: ['boolean'] },
      until: { types: ['null', 'string'], format: 'date-time' },
      message_mm: { types: ['null', 'string'] },
      message_en: { types: ['null', 'string'] },
      version: { types: ['string'] },
      server_time: { types: ['string'], format: 'date-time' },
    } as Record<string, Member>,
  },
};
// Part 1 Problem.errors[].items
const PART1_FIELD_ERROR = {
  required: ['field', 'code'],
  members: { field: 'string', code: 'string', params: 'object' },
};

/** The JSON types a schema admits — `type`, a `type` list, or the branches of `anyOf`. */
function typesOf(schema: Schema): string[] {
  if (Array.isArray(schema.anyOf))
    return [...new Set((schema.anyOf as Schema[]).flatMap(typesOf))].sort();
  if (Array.isArray(schema.type)) return [...(schema.type as string[])].sort();
  return typeof schema.type === 'string' ? [schema.type] : [];
}

function formatOf(schema: Schema): string | undefined {
  if (typeof schema.format === 'string') return schema.format;
  return (schema.anyOf as Schema[] | undefined)?.map(formatOf).find((f) => f !== undefined);
}

type Constructor = abstract new (...args: never[]) => unknown;
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);
const VERB: Record<number, string> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.DELETE]: 'DELETE',
};

/** `"GET /branches/{id}"` of every handler reachable from a module: the route table in OpenAPI's spelling. */
function routeTable(module: Constructor, seen = new Set<Constructor>()): Set<string> {
  const table = new Set<string>();
  if (seen.has(module)) return table;
  seen.add(module);
  const controllers = (Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, module) ??
    []) as Constructor[];
  for (const controller of controllers) {
    const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
    const prototype = controller.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(prototype)) {
      const handler = prototype[name];
      if (typeof handler !== 'function' || !Reflect.hasMetadata(METHOD_METADATA, handler)) continue;
      const verb = VERB[Number(Reflect.getMetadata(METHOD_METADATA, handler))];
      const own = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
      const path = `/${base}/${own}`
        .replace(/\/+/g, '/')
        .replace(/\/$/, '')
        .replace(/^\/v1/, '')
        .replace(/:([A-Za-z_]+)/g, '{$1}');
      if (verb !== undefined) table.add(`${verb} ${path}`);
    }
  }
  const imports = (Reflect.getMetadata(MODULE_METADATA.IMPORTS, module) ?? []) as Constructor[];
  for (const child of imports) for (const route of routeTable(child, seen)) table.add(route);
  return table;
}

// Documented before its controller exists (add-discount-codes A2b: the sale link; the controller comes with the
// checkout part). Delete the entry when the route is served; an entry that is served is harmless.
const AHEAD_OF_ITS_CONTROLLER = new Set([
  'POST /sales/{id}/discount-code',
  'DELETE /sales/{id}/discount-code',
]);

const document = buildOpenApiDocument('0.1.0');
const schemas = (document.components as { schemas: Record<string, Schema> }).schemas;

describe('generated OpenAPI document (task 4.20 · design D5)', () => {
  it('serves under /api/v1', () => {
    expect(document.servers).toStrictEqual([{ url: '/api/v1' }]);
    const paths = Object.keys(document.paths as object);
    expect(paths).toEqual(expect.arrayContaining(['/health', '/system/status', '/company']));
  });

  // Every documented operation is a route of AppModule, read from the controllers' decorators: a new endpoint adds
  // nothing here (a hand-written list of every path broke each PR that added a route — #339, #354, #369).
  it('documents no operation that no controller serves', () => {
    const served = routeTable(AppModule);
    const paths = document.paths as Record<string, Record<string, unknown>>;
    const unserved = Object.entries(paths).flatMap(([path, operations]) =>
      Object.keys(operations)
        .filter((method) => METHODS.has(method))
        .map((method) => `${method.toUpperCase()} ${path}`)
        .filter((operation) => !served.has(operation) && !AHEAD_OF_ITS_CONTROLLER.has(operation)),
    );
    expect(unserved).toStrictEqual([]);
  });

  // add-customer-management task 3.13 — the eight operations with Part 3's operation ids.
  it('the customer paths carry the eight operations of Part 3', () => {
    const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths['/customers']?.get?.operationId).toBe('customerList');
    expect(paths['/customers']?.post?.operationId).toBe('customerCreate');
    expect(paths['/customers/{id}']?.get?.operationId).toBe('customerGet');
    expect(paths['/customers/{id}']?.patch?.operationId).toBe('customerUpdate');
    expect(paths['/customers/{id}/status']?.post?.operationId).toBe('customerSetStatus');
    expect(paths['/customers/{id}/archive']?.post?.operationId).toBe('customerArchive');
    expect(paths['/customers/{id}/restore']?.post?.operationId).toBe('customerRestore');
    expect(paths['/customers/{id}/timeline']?.get?.operationId).toBe('customerTimeline');
  });

  // add-role-permission-matrix task 6.4 — the ten operations of P1.PERM.01 · P1.RL.01 – 06 · P1.EMP.10 / 11 / 11b with
  // Part 1 v1.13's operation ids (that each is served is checked by the route-table test above).
  it('the role paths carry the ten operations of Part 1 v1.13', () => {
    const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths['/permissions']?.get?.operationId).toBe('listPermissions');
    expect(paths['/roles']?.get?.operationId).toBe('listRoles');
    expect(paths['/roles']?.post?.operationId).toBe('createRole');
    expect(paths['/roles/{id}']?.get?.operationId).toBe('getRole');
    expect(paths['/roles/{id}']?.patch?.operationId).toBe('patchRole');
    expect(paths['/roles/{id}/permissions']?.put?.operationId).toBe('setRolePermissions');
    expect(paths['/roles/{id}/archive']?.post?.operationId).toBe('archiveRole');
    expect(paths['/employees/{id}/roles']?.get?.operationId).toBe('listEmployeeRoles');
    expect(paths['/employees/{id}/roles']?.post?.operationId).toBe('assignEmployeeRole');
    expect(paths['/employees/{id}/roles/{assignment_id}/revoke']?.post?.operationId).toBe(
      'revokeEmployeeRole',
    );
  });

  // add-branch-management task 3.12 — the operations of P1.BR.02 – 05 with Part 1's operation ids.
  it('the branch paths carry the four operations of Part 1 v1.7', () => {
    const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths['/branches']?.post?.operationId).toBe('createBranch');
    expect(paths['/branches/{id}']?.get?.operationId).toBe('getBranch');
    expect(paths['/branches/{id}']?.patch?.operationId).toBe('patchBranch');
    expect(paths['/branches/{id}/status']?.post?.operationId).toBe('setBranchStatus');
  });

  // add-booking-cancel-reasons A2 — P3.CRS.01 / 02 with Part 3's operation ids (OpenAPI 1.2.0).
  it('the cancel-reason path carries the list and the create of Part 3', () => {
    const paths = document.paths as Record<string, Record<string, { operationId?: string }>>;
    expect(paths['/booking-cancel-reasons']?.get?.operationId).toBe('cancelReasonList');
    expect(paths['/booking-cancel-reasons']?.post?.operationId).toBe('cancelReasonCreate');
    // A3 — P3.CRS.03 – 05.
    expect(paths['/booking-cancel-reasons/order']?.put?.operationId).toBe('cancelReasonReorder');
    expect(paths['/booking-cancel-reasons/{id}']?.patch?.operationId).toBe('cancelReasonUpdate');
    expect(paths['/booking-cancel-reasons/{id}/archive']?.post?.operationId).toBe(
      'cancelReasonArchive',
    );
    expect(schemas.CancelReasonUpdate?.required).toStrictEqual(['expected_updated_at']);
    expect(schemas.CancelReasonOrder?.required).toStrictEqual(['ids']);
    expect(schemas.CancelReason?.required).toEqual(
      expect.arrayContaining([
        'id',
        'name_mm',
        'requires_note',
        'system_code',
        'sort_order',
        'status',
      ]),
    );
  });

  // add-company-profile task 2.10 — copied from Part 1 v1.7 (OpenAPI 1.7.0) `paths./company`.
  it('P1.CO.01 / P1.CO.02 have the tag, permission, header, body and responses of Part 1 v1.7', () => {
    const company = (document.paths as Record<string, Record<string, Schema>>)['/company'] ?? {};
    const { get, patch } = company as { get: Schema; patch: Schema };
    expect(get).toMatchObject({
      tags: ['company'],
      operationId: 'getCompany',
      'x-permission': 'any staff',
    });
    expect(Object.keys(get.responses as object).sort()).toStrictEqual(['200', '401']);
    expect(get.responses).toMatchObject({
      '200': {
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Company' } } },
      },
    });
    expect(patch).toMatchObject({
      tags: ['company'],
      operationId: 'patchCompany',
      'x-permission': 'company.update (company master: company scope)',
      parameters: [{ name: 'X-Requested-With', in: 'header', required: true }],
      requestBody: {
        required: true,
        content: { 'application/json': { schema: { $ref: '#/components/schemas/CompanyUpdate' } } },
      },
    });
    expect(Object.keys(patch.responses as object).sort()).toStrictEqual([
      '200',
      '400',
      '401',
      '403',
      '409',
      '422',
    ]);
  });

  it.each(Object.entries(PART1))(
    '%s has the required members and types of Part 1',
    (name, part1) => {
      const generated = schemas[name] as Schema;
      expect(generated).toBeDefined();
      expect(generated.required).toEqual(expect.arrayContaining(part1.required));
      const properties = generated.properties as Record<string, Schema>;
      for (const [member, expected] of Object.entries(part1.members)) {
        const property = properties[member];
        expect(property, `${name}.${member}`).toBeDefined();
        expect(typesOf(property as Schema), `${name}.${member} type`).toStrictEqual(
          [...expected.types].sort(),
        );
        if (expected.format !== undefined)
          expect(formatOf(property as Schema), `${name}.${member} format`).toBe(expected.format);
      }
    },
  );

  it('Problem.errors items have the members and types of Part 1', () => {
    const errors = (schemas.Problem?.properties as Record<string, Schema>).errors as Schema;
    const items = errors.items as Schema;
    expect(items.required).toEqual(expect.arrayContaining(PART1_FIELD_ERROR.required));
    const properties = items.properties as Record<string, Schema>;
    for (const [member, type] of Object.entries(PART1_FIELD_ERROR.members)) {
      expect(typesOf(properties[member] as Schema), member).toStrictEqual([type]);
    }
  });

  it('Health has exactly the two members status and time', () => {
    const health = schemas.Health as Schema;
    expect(Object.keys(health.properties as object).sort()).toStrictEqual(['status', 'time']);
    expect((health.properties as Record<string, Schema>).status?.enum).toStrictEqual([
      'ok',
      'degraded',
    ]);
  });

  it('every $ref points at a schema in components', () => {
    const refs = JSON.stringify(document).match(/#\/components\/schemas\/\w+/g) ?? [];
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(schemas[ref.split('/').pop() as string], ref).toBeDefined();
  });
});
