import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from './document.js';

// add-attachments-upload task 1.5 — the generated Attachment, AttachmentUpload, SignedUrl and
// RemoveRequest equal OpenAPI Part 8 (API-ERR-03 · CG-API-03), copied from point-sdd
// docs/api/openapi/part8-platform.yaml (v1.1) because CI does not check out point-sdd: members, types,
// formats, enums, required lists and `maxLength`. `AttachmentUpload.file` is the file part (`format:
// binary`), although the Zod schema reads the file's NAME. Part 8 writes a
// nullable object as `oneOf`, Zod as `anyOf`; both are read as one schema whose types include `null`.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const IMPORT_ENTITIES = [
  'customers',
  'service_categories',
  'services',
  'product_categories',
  'products',
  'suppliers',
  'employees',
];
const PART8: Record<string, Schema> = {
  AttachmentUpload: {
    required: ['file', 'purpose'],
    properties: {
      file: { type: 'string', format: 'binary' },
      purpose: { type: 'string', enum: ['image', 'document', 'import'] },
    },
  },
  Attachment: {
    required: [
      'id',
      'entity_type',
      'entity_id',
      'kind',
      'file_name',
      'mime_type',
      'size_bytes',
      'staging',
      'uploaded_by',
      'uploaded_at',
    ],
    properties: {
      id: uuid,
      entity_type: { type: 'string' },
      entity_id: uuid,
      kind: { type: 'integer', enum: [1, 2, 3] },
      file_name: { type: 'string' },
      mime_type: { type: 'string' },
      size_bytes: { type: 'integer' },
      image: {
        oneOf: [
          {
            required: ['width', 'height', 'variants'],
            properties: {
              width: { type: 'integer' },
              height: { type: 'integer' },
              variants: {
                type: 'array',
                items: { type: 'string', enum: ['original', 'w400', 'w800', 'w1600'] },
              },
            },
          },
          { type: 'null' },
        ],
      },
      staging: { type: 'boolean' },
      expires_at: { type: ['string', 'null'], format: 'date-time' },
      uploaded_by: {
        required: ['user_id', 'display_name'],
        properties: { user_id: uuid, display_name: { type: 'string' } },
      },
      uploaded_at: dateTime,
      deleted_at: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  SignedUrl: {
    required: ['url', 'expires_at'],
    properties: { url: { type: 'string', format: 'uri' }, expires_at: dateTime },
  },
  // add-data-export task 1.3 - P8.EXP.01 - 04 (`Export` and `ExportCreate` of part8-platform.yaml; the
  // download link answers `SignedUrl`). `ExportCreate.query` is an open object. v1.5: `kind`, `format` and
  // `size` are the numeric codes (owner answer of 03/Dec/2026).
  ExportCreate: {
    required: ['kind', 'format'],
    properties: {
      kind: { type: 'integer', enum: [1, 2, 3, 4] },
      key: { type: 'string' },
      format: { type: 'integer', enum: [1, 2, 3] },
      query: { type: 'object' },
      branch_id: uuid,
      size: { type: 'integer', enum: [1, 2] },
      language: { type: 'integer', enum: [1, 2] },
    },
  },
  Export: {
    required: ['id', 'kind', 'format', 'status', 'truncated', 'created_at'],
    properties: {
      id: uuid,
      kind: { type: 'integer', enum: [1, 2, 3, 4] },
      key: { type: ['string', 'null'] },
      format: { type: 'integer', enum: [1, 2, 3] },
      status: { type: 'string', enum: ['queued', 'running', 'completed', 'failed'] },
      row_count: { type: ['integer', 'null'] },
      truncated: { type: 'boolean' },
      file_name: { type: ['string', 'null'] },
      size_bytes: { type: ['integer', 'null'] },
      error_code: { type: ['string', 'null'] },
      error_params: { type: ['object', 'null'], additionalProperties: { type: 'number' } },
      created_at: dateTime,
      completed_at: { type: ['string', 'null'], format: 'date-time' },
      expires_at: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  // add-data-import task 1.4 - P8.IMP.03 / 05 / 07 (`ImportOptions`, `ImportCreate`, `ImportMapping`, `ImportJob`
  // and `ImportRow` of part8-platform.yaml). `Attachment` is the file member of `ImportJob`.
  ImportOptions: {
    properties: {
      sheet_name: { type: ['string', 'null'] },
      effective_from: { type: ['string', 'null'], format: 'date' },
      create_missing_categories: { type: 'boolean' },
    },
  },
  ImportCreate: {
    required: ['source', 'entity_type', 'file_attachment_id'],
    properties: {
      source: { type: 'integer', enum: [1, 2] },
      entity_type: { type: 'string', enum: IMPORT_ENTITIES },
      file_attachment_id: uuid,
      options: {
        properties: {
          sheet_name: { type: ['string', 'null'] },
          effective_from: { type: ['string', 'null'], format: 'date' },
          create_missing_categories: { type: 'boolean' },
        },
      },
    },
  },
  ImportMapping: {
    required: ['mapping'],
    properties: {
      mapping: { type: 'object' },
      options: {
        properties: {
          sheet_name: { type: ['string', 'null'] },
          effective_from: { type: ['string', 'null'], format: 'date' },
          create_missing_categories: { type: 'boolean' },
        },
      },
    },
  },
  ImportJob: {
    required: [
      'id',
      'source',
      'entity_type',
      'status',
      'processing',
      'file',
      'headers',
      'total_rows',
      'valid_rows',
      'error_rows',
      'imported_rows',
      'skipped_rows',
      'created_by',
      'created_at',
      'updated_at',
    ],
    properties: {
      id: uuid,
      source: { type: 'integer', enum: [1, 2] },
      entity_type: { type: 'string', enum: IMPORT_ENTITIES },
      status: { type: 'integer', enum: [0, 1, 2, 3, 4] },
      processing: { type: ['string', 'null'], enum: ['validating', 'confirming'] },
      file: { type: 'object' },
      headers: { type: 'array', items: { type: 'string' } },
      mapping: { type: ['object', 'null'] },
      suggested_mapping: { type: 'object' },
      options: { type: ['object', 'null'] },
      total_rows: { type: 'integer' },
      valid_rows: { type: 'integer' },
      error_rows: { type: 'integer' },
      imported_rows: { type: 'integer' },
      skipped_rows: { type: 'integer' },
      error_message: { type: ['string', 'null'] },
      created_by: {
        required: ['user_id', 'display_name'],
        properties: { user_id: uuid, display_name: { type: 'string' } },
      },
      created_at: dateTime,
      validated_at: { type: ['string', 'null'], format: 'date-time' },
      confirmed_at: { type: ['string', 'null'], format: 'date-time' },
      confirmed_by: {
        type: ['object', 'null'],
        required: ['user_id', 'display_name'],
        properties: { user_id: uuid, display_name: { type: 'string' } },
      },
      cancelled_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: dateTime,
    },
  },
  ImportRow: {
    required: ['row_number', 'status', 'raw_data', 'errors'],
    properties: {
      row_number: { type: 'integer' },
      status: { type: 'integer', enum: [1, 2, 3, 4, 5] },
      raw_data: { type: 'object' },
      mapped_data: { type: 'object' },
      errors: {
        type: 'array',
        items: {
          required: ['column', 'message_key'],
          properties: { column: { type: 'string' }, message_key: { type: 'string' } },
        },
      },
      outcome: {
        type: ['object', 'null'],
        required: ['kind'],
        properties: {
          kind: { type: 'string', enum: ['create', 'reuse_existing', 'duplicate_in_file'] },
          entity_id: { type: ['string', 'null'], format: 'uuid' },
          first_row: { type: ['integer', 'null'] },
        },
      },
      entity_id: { type: ['string', 'null'], format: 'uuid' },
    },
  },
  RemoveRequest: { properties: { reason: { type: ['string', 'null'], maxLength: 1000 } } },
  // add-notifications-inbox task 6.11 - P8.NTF.01 - 05 (`Notification` and `ReadAllRequest` of part8-platform.yaml;
  // the page, the count and the read-all answer are inline objects there, components here). `total` is pinned to
  // null by P8.NTF.01 ("a count under the filters is not cheap"), narrower than the YAML's integer-or-null.
  Notification: {
    required: ['id', 'type_code', 'category', 'template_key', 'payload', 'created_at', 'read_at'],
    properties: {
      id: uuid,
      type_code: { type: 'string' },
      category: { type: 'integer', enum: [1, 2, 3, 4, 5, 6] },
      template_key: { type: 'string' },
      payload: { type: 'object' },
      link_path: { type: ['string', 'null'] },
      entity_type: { type: ['string', 'null'] },
      entity_id: { type: ['string', 'null'], format: 'uuid' },
      branch_id: { type: ['string', 'null'], format: 'uuid' },
      created_at: dateTime,
      read_at: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  NotificationPage: {
    required: ['items', 'next_cursor', 'unread_count'],
    properties: {
      items: { type: 'array', items: { type: 'object' } },
      next_cursor: { type: ['string', 'null'] },
      total: { type: 'null' },
      unread_count: { type: 'integer' },
    },
  },
  UnreadCount: { required: ['count'], properties: { count: { type: 'integer' } } },
  // add-notifications-inbox task 7.7 - P8.NTT.01 / 02 (`NotificationType` and `NotificationTypeUpdate`).
  NotificationType: {
    required: [
      'code',
      'category',
      'is_mandatory',
      'enabled',
      'default_recipient_rule',
      'emitted_by',
      'updated_at',
    ],
    properties: {
      code: { type: 'string' },
      category: { type: 'integer', enum: [1, 2, 3, 4, 5, 6] },
      is_mandatory: { type: 'boolean' },
      enabled: { type: 'boolean' },
      default_recipient_rule: { type: 'integer', enum: [1, 2, 3, 4] },
      related_code: { type: ['string', 'null'] },
      emitted_by: { type: 'string' },
      updated_at: dateTime,
    },
  },
  NotificationTypeUpdate: {
    required: ['enabled'],
    properties: { enabled: { type: 'boolean' }, expected_updated_at: dateTime },
  },
  ReadAllRequest: { properties: { up_to: dateTime } },
  ReadAllResult: {
    required: ['updated_count', 'unread_count'],
    properties: { updated_count: { type: 'integer' }, unread_count: { type: 'integer' } },
  },
  // add-employee-documents task 1.7 — P8.DOC.02 (OpenAPI Part 8 v1.4): 1 to 20 staging uploads.
  DocumentAttach: {
    required: ['attachment_ids'],
    properties: {
      attachment_ids: { type: 'array', items: uuid, minItems: 1, maxItems: 20 },
    },
  },
};

const generated = (buildOpenApiDocument('0.1.0').components as { schemas: Record<string, Schema> })
  .schemas;

/** The types, format, enum, maxLength, members and required list of a schema, read through `oneOf` / `anyOf`. */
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
  for (const key of ['format', 'values', 'maxLength', 'minItems', 'maxItems'])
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

describe('generated schemas = OpenAPI Part 8 (add-attachments-upload task 1.5 · add-data-export task 1.3 · add-data-import task 1.4)', () => {
  it.each(Object.keys(PART8))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PART8[name] as Schema, generated[name] as Schema, name);
  });
});

// add-notifications-inbox task 6.11 — the five operations of the bell as OpenAPI Part 8 lists them: the method, the
// operation id and `x-permission: self` (the three writes also carry the CSRF header).
describe('the bell paths = OpenAPI Part 8 (add-notifications-inbox task 6.11)', () => {
  const paths = buildOpenApiDocument('0.1.0').paths as Record<
    string,
    Record<string, { operationId: string; 'x-permission': string; parameters?: { name: string }[] }>
  >;
  it.each([
    ['/notifications', 'get', 'notificationList', false],
    ['/notifications/unread-count', 'get', 'notificationUnreadCount', false],
    ['/notifications/read-all', 'post', 'notificationReadAll', true],
    ['/notifications/{id}/read', 'post', 'notificationRead', true],
    ['/notifications/{id}', 'delete', 'notificationDelete', true],
  ])('%s %s is %s', (path, method, operationId, csrf) => {
    const operation = paths[path]?.[method];
    expect(operation?.operationId).toBe(operationId);
    expect(operation?.['x-permission']).toBe('self');
    const names = (operation?.parameters ?? []).map((parameter) => parameter.name);
    expect(names.includes('X-Requested-With')).toBe(csrf);
  });
});

// add-data-export task 3.7 - P8.EXP.01 - 04: the operations and the status codes of part8-platform.yaml
// (`/exports`, `/exports/{id}`, `/exports/{id}/url`), with the 403 of the link (owner R3 = B).
type Operation = { responses?: Record<string, { content?: Record<string, { schema?: Schema }> }> };
const EXPORT_OPERATIONS: readonly [string, 'get' | 'post', string, readonly string[], string][] = [
  ['/exports', 'post', 'exportCreate', ['200', '202', '400', '401', '403', '422'], 'Export'],
  ['/exports', 'get', 'exportList', ['200', '401'], ''],
  ['/exports/{id}', 'get', 'exportGet', ['200', '401', '404'], 'Export'],
  ['/exports/{id}/url', 'get', 'exportUrl', ['200', '401', '403', '404', '409'], 'SignedUrl'],
];

describe('export operations = OpenAPI Part 8 (add-data-export task 3.7)', () => {
  const paths = buildOpenApiDocument('0.0.0').paths as Record<string, Record<string, Operation>>;
  it.each(EXPORT_OPERATIONS)('%s %s', (path, method, operationId, codes, ref) => {
    const operation = paths[path]?.[method] as (Operation & { operationId?: string }) | undefined;
    expect(operation?.operationId).toBe(operationId);
    expect(Object.keys(operation?.responses ?? {}).sort()).toStrictEqual([...codes].sort());
    const ok = operation?.responses?.[method === 'post' ? '202' : '200'];
    if (ref !== '')
      expect(ok?.content?.['application/json']?.schema).toStrictEqual({
        $ref: `#/components/schemas/${ref}`,
      });
  });
});

// add-notifications-inbox task 7.7 — the two operations of the notification types: the operation id, the
// permission and the status codes of part8-platform.yaml.
describe('the notification type paths = OpenAPI Part 8 (add-notifications-inbox task 7.7)', () => {
  const paths = buildOpenApiDocument('0.1.0').paths as Record<
    string,
    Record<
      string,
      { operationId: string; 'x-permission': string; responses: Record<string, unknown> }
    >
  >;
  it.each([
    ['/notification-types', 'get', 'notificationTypeList', ['200', '401', '403']],
    [
      '/notification-types/{code}',
      'patch',
      'notificationTypeUpdate',
      ['200', '400', '401', '403', '404', '409'],
    ],
  ])('%s %s', (path, method, operationId, codes) => {
    const operation = paths[path]?.[method];
    expect(operation?.operationId).toBe(operationId);
    expect(operation?.['x-permission']).toMatch(/^notification\.(view\+|update) /);
    expect(Object.keys(operation?.responses ?? {}).sort()).toStrictEqual([...codes].sort());
  });
});
