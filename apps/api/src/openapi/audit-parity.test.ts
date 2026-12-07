import { describe, expect, it } from 'vitest';

import { expectParity } from '../../test/helpers/openapi-parity.js';
import { buildOpenApiDocument } from './document.js';

// add-audit-log-screen task 3.2 — `auditList`, `auditGet` and the two DTOs equal OpenAPI Part 8 1.6.0 (API Part 8 v1.6
// P8.AUD.01 / 02 — owner AL-A = A, AL-C = A; API-META-01 · CG-API-08). Part 8 lives in point-sdd, which CI does not check
// out, so the members are copied here from docs/api/openapi/part8-platform.yaml components.schemas AuditEventListItem /
// AuditEvent and paths./audit-events.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const nullableUuid = { type: ['string', 'null'], format: 'uuid' };
const nullableString = { type: ['string', 'null'] };

const LIST_ITEM_PROPERTIES: Record<string, Schema> = {
  id: uuid,
  occurred_at: { type: 'string', format: 'date-time' },
  source: { type: 'integer', enum: [1, 2, 3] },
  action: { type: 'string' },
  entity_type: { type: 'string' },
  entity_id: nullableUuid,
  branch_id: nullableUuid,
  actor: {
    oneOf: [
      {
        type: 'object',
        required: ['user_id', 'display_name'],
        properties: { user_id: uuid, display_name: { type: 'string' } },
      },
      { type: 'null' },
    ],
  },
  device_label: nullableString,
  reason: nullableString,
  has_changes: { type: 'boolean' },
  request_id: nullableUuid,
  link_path: nullableString,
};

const LIST_ITEM: Schema = {
  type: 'object',
  required: ['id', 'occurred_at', 'source', 'action', 'entity_type', 'has_changes'],
  properties: LIST_ITEM_PROPERTIES,
};

const PART8: Record<string, Schema> = {
  AuditEventListItem: LIST_ITEM,
  AuditEvent: {
    type: 'object',
    required: [
      'id',
      'occurred_at',
      'source',
      'action',
      'entity_type',
      'has_changes',
      'changes',
      'related',
    ],
    properties: {
      ...LIST_ITEM_PROPERTIES,
      changes: {
        type: 'array',
        items: {
          type: 'object',
          required: ['field', 'label_key'],
          properties: {
            field: { type: 'string' },
            label_key: { type: 'string' },
            before: {},
            after: {},
          },
        },
      },
      before_data: { type: ['object', 'null'] },
      after_data: { type: ['object', 'null'] },
      // The YAML writes a $ref to AuditEventListItem; the parity reads the shape it points at.
      related: { type: 'array', items: LIST_ITEM },
    },
  },
};

interface Operation {
  readonly operationId?: string;
  readonly parameters?: readonly { readonly name: string; readonly in: string }[];
}

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;
const paths = document.paths as Record<string, Record<string, Operation>>;

describe('add-audit-log-screen task 3.2 — the audit DTOs = OpenAPI Part 8 1.6.0', () => {
  it.each(Object.keys(PART8))('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PART8[name] as Schema, generated[name] as Schema, name);
  });
});

describe('add-audit-log-screen task 3.2 — the two operations', () => {
  it('lists the log with the filters of P8.AUD.01', () => {
    const operation = paths['/audit-events']?.get;
    expect(operation?.operationId).toBe('auditList');
    expect(operation?.parameters?.map((parameter) => parameter.name)).toStrictEqual([
      'entity_type',
      'entity_id',
      'actor_user_id',
      'branch_id',
      'source',
      'action',
      'request_id',
      'from',
      'to',
      'cursor',
      'limit',
    ]);
  });

  it('opens one row, and nothing writes the log (D-AUD-02)', () => {
    expect(paths['/audit-events/{id}']?.get?.operationId).toBe('auditGet');
    expect(Object.keys(paths['/audit-events'] ?? {})).toStrictEqual(['get']);
    expect(Object.keys(paths['/audit-events/{id}'] ?? {})).toStrictEqual(['get']);
  });
});
