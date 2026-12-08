import { describe, expect, it } from 'vitest';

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

const document = buildOpenApiDocument('0.1.0');
const schemas = (document.components as { schemas: Record<string, Schema> }).schemas;

describe('generated OpenAPI document (task 4.20 · design D5)', () => {
  it('serves under /api/v1 with the two paths of this change and the company of add-company-profile', () => {
    expect(document.servers).toStrictEqual([{ url: '/api/v1' }]);
    expect(Object.keys(document.paths as object).sort()).toStrictEqual([
      // add-attendance-records task 1.5 — P5.ATR.01 – 09 and P5.EXC.01 – 02.
      '/attendance/evidence',
      '/attendance/exceptions',
      '/attendance/exceptions/{id}/resolve',
      '/attendance/records',
      '/attendance/records/{id}',
      '/attendance/records/{id}/clock-out',
      '/attendance/records/{id}/void',
      '/attendance/summary',
      '/attendance/today',
      // add-booking-cancel-reasons A2 / A3 — P3.CRS.01 – 05.
      '/booking-cancel-reasons',
      '/booking-cancel-reasons/order',
      '/booking-cancel-reasons/{id}',
      '/booking-cancel-reasons/{id}/archive',
      // add-booking-list task 3.4 — P3.BKG.01.
      '/bookings',
      // add-branch-management task 3.12 — P1.BR.02 – 05.
      '/branches',
      '/branches/{id}',
      // add-attendance-clock A2 — P5.QR.01 – 03.
      '/branches/{id}/attendance-qr',
      '/branches/{id}/attendance-qr/revoke',
      '/branches/{id}/status',
      // add-commission-plans A2 — P5.COM.01 and P5.COM.02.
      '/commission-plans',
      '/commission-plans/{id}',
      '/commission-plans/{id}/archive',
      '/commission-plans/{id}/new-version',
      '/commission-plans/{id}/restore',
      '/company',
      // add-customer-management task 3.13 — P3.CUS.01 and P3.CUS.03 – 09.
      '/customers',
      '/customers/{id}',
      '/customers/{id}/archive',
      '/customers/{id}/restore',
      '/customers/{id}/status',
      '/customers/{id}/timeline',
      // add-discount-codes A2b — discount code edit, archive, restore, checkout list, sale link.
      '/discount-codes',
      '/discount-codes/available',
      '/discount-codes/{id}',
      '/discount-codes/{id}/archive',
      '/discount-codes/{id}/restore',
      // add-data-export task 3.7 - P8.EXP.01 - 04.
      '/exports',
      '/exports/{id}',
      '/exports/{id}/url',
      '/health',
      // add-leave-types task 2.11 — P2.LVT.01 – 04.
      '/leave-types',
      '/leave-types/{id}',
      '/leave-types/{id}/archive',
      // add-leave-requests task 5.1 — P2.LV.01 – 09.
      '/leaves',
      '/leaves/{id}',
      '/leaves/{id}/affected-bookings',
      '/leaves/{id}/approve',
      '/leaves/{id}/cancel',
      '/leaves/{id}/reject',
      // add-attendance-clock A3 / A4 — P5.ATT.01 – 04.
      '/me/attendance',
      '/me/attendance/clock-in',
      '/me/attendance/clock-out',
      '/me/attendance/status',
      // add-commission-estimate — P5.CMS.02.
      '/me/earnings',
      '/me/leaves',
      // add-stock-transfers task 4.6 — P6.TRF.02.
      '/me/stock-transfers',
      // add-notifications-inbox task 6.11 — P8.NTF.01 – 05.
      '/notification-types',
      '/notification-types/{code}',
      '/notifications',
      '/notifications/read-all',
      '/notifications/unread-count',
      '/notifications/{id}',
      '/notifications/{id}/read',
      // add-payroll-runs A2b — P5.RUN.01 – 03 and 15.
      '/payroll-runs',
      '/payroll-runs/{id}',
      '/payroll-runs/{id}/cancel',
      '/product-categories',
      '/product-categories/order',
      '/product-categories/{id}',
      '/product-categories/{id}/archive',
      '/product-categories/{id}/restore',
      '/products',
      '/products/{id}',
      '/products/{id}/archive',
      '/products/{id}/restore',
      // add-purchases task 4.8 — P6.PUR.01 – 08.
      '/purchases',
      '/purchases/{id}',
      '/purchases/{id}/cancel',
      '/purchases/{id}/items',
      '/purchases/{id}/post',
      '/purchases/{id}/request-post',
      // add-settings-store task 3.12 — P1.SET.01 – 05.
      // add-reports-sales task 1.12 — P8.RPT.01 – .06.
      '/reports',
      '/reports/attendance-leave',
      '/reports/barber-performance',
      '/reports/bookings-customers',
      '/reports/closing-cash',
      '/reports/commission-payroll',
      '/reports/discounts-refunds',
      '/reports/payments',
      '/reports/sales',
      '/reports/stock',
      '/sales/{id}/discount-code',
      // add-price-override A — price override endpoint.
      '/sales/{id}/items/{item_id}/price',
      // add-global-search A1 — P1.SYS.04.
      '/search',
      '/settings',
      '/settings/effective',
      '/settings/{key}',
      '/settings/{key}/history',
      '/settings/{key}/reset',
      '/stock-adjustment-reasons',
      '/stock-adjustment-reasons/order',
      '/stock-adjustment-reasons/{id}',
      '/stock-adjustment-reasons/{id}/status',
      // add-stock-counts task 4.5 — P6.CNT.01 – 08.
      '/stock-counts',
      '/stock-counts/{id}',
      '/stock-counts/{id}/cancel',
      '/stock-counts/{id}/items',
      '/stock-counts/{id}/post',
      '/stock-counts/{id}/review',
      // add-stock-transfers task 4.6 — P6.TRF.01 and P6.TRF.03 – 09.
      '/stock-transfers',
      '/stock-transfers/{id}',
      '/stock-transfers/{id}/cancel',
      '/stock-transfers/{id}/items',
      '/stock-transfers/{id}/receive',
      '/stock-transfers/{id}/send',
      '/suppliers',
      // add-purchases task 4.8 — P6.SUP.02.
      '/suppliers/picker',
      '/suppliers/{id}',
      '/suppliers/{id}/archive',
      '/suppliers/{id}/restore',
      // add-jobs-panel task 2.6 — P1.SYS.05.
      '/system/jobs',
      // add-settings-store task 4.1 — P1.SYS.03.
      '/system/maintenance',
      '/system/status',
    ]);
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
