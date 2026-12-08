import {
  branchCreateSchema,
  branchStatusSchema,
  branchUpdateSchema,
  employeeCreateSchema,
  rolePermissionsSchema,
  socialLinksSchema,
} from '@point/shared';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import { buildOpenApiDocument } from './document.js';

// OpenAPI parity of the four response schemas of add-foundation-auth-access (API-ERR-03 · P1.ME.01 ·
// P1.BR.01 · P1.EMP.06 · design D15) — task 1.6. Part 1 lives in point-sdd, which CI does not check
// out, so the schemas are copied here from point-sdd docs/api/openapi/part1-foundation.yaml (v1.6,
// components.schemas MeResponse, Grant, BranchSummary, BranchAssignment and the EmployeeRef that
// MeResponse.employee extends). The full comparison (`openapi:check`) is add-ci-guard-rails.
// add-company-profile task 1.5 adds Company and SocialLinks from Part 1 v1.7 (OpenAPI 1.7.0).
// add-branch-management task 1.7 adds, from Part 1 v1.7 (OpenAPI 1.7.0): Branch, BranchCreate,
// BranchUpdate, the setBranchStatus body and its 409 branch_in_use context — with their maxLength /
// minimum / maximum / maxItems bounds (for every schema here, SocialLinks included) and, by sample
// values, their patterns.

type Schema = Record<string, unknown>;

const uuid = { type: 'string', format: 'uuid' };
const dateTime = { type: 'string', format: 'date-time' };
const nullableText = { type: ['string', 'null'] };
const link = { type: ['string', 'null'], format: 'uri', maxLength: 1000, pattern: '^https?://' };
const textUpTo = (maxLength: number) => ({ type: ['string', 'null'], maxLength });
const httpLink = { format: 'uri', maxLength: 1000, pattern: '^https?://' };
// add-branch-management task 1.7 — BranchCreate / BranchUpdate as Part 1 v1.7 writes them (owner BR1:
// no code on the update; owner BR3: address / link limits; the DB columns: phone 50, e-mail 255).
const BRANCH_MEMBERS: Record<string, Schema> = {
  name_mm: { type: 'string', maxLength: 255 },
  name_en: textUpTo(255),
  phone: textUpTo(50),
  email: { type: ['string', 'null'], format: 'email', maxLength: 255 },
  address_mm: textUpTo(1000),
  address_en: textUpTo(1000),
  website_url: { type: ['string', 'null'], ...httpLink },
  social_links: { $ref: '#/components/schemas/SocialLinks' },
  latitude: { type: ['number', 'null'], minimum: -90, maximum: 90 },
  longitude: { type: ['number', 'null'], minimum: -180, maximum: 180 },
  location_radius_meters: { type: ['integer', 'null'], minimum: 10, maximum: 2000 },
  map_url: { type: ['string', 'null'], ...httpLink },
};
const PART1: Record<string, Schema> = {
  // add-company-profile task 1.5 — Part 1 v1.7 (OpenAPI 1.7.0): Company and the SocialLinks it shares
  // with the branches (CP1 · CP2).
  SocialLinks: {
    type: 'object',
    properties: {
      facebook: link,
      tiktok: link,
      viber: { type: ['string', 'null'], maxLength: 1000 },
      instagram: link,
      youtube: link,
      other: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          required: ['label', 'url'],
          properties: {
            label: { type: 'string', maxLength: 50 },
            url: { type: 'string', format: 'uri', maxLength: 1000, pattern: '^https?://' },
          },
        },
      },
    },
  },
  // add-jobs-panel task 2.6 — the inline response of GET /system/jobs (P1.SYS.05), Part 1 v1.9. The two
  // wording differences of the brief ("Contradictions" 2 and 4): `schedule` is absent, never null, and
  // `backups[].kind` is the string of the enum, not a smallint.
  SystemJobs: {
    type: 'object',
    required: ['items', 'backups'],
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          required: ['name', 'failures_24h', 'queued'],
          properties: {
            name: { type: 'string' },
            schedule: { type: 'string' },
            last_success_at: dateTime,
            last_failure_at: dateTime,
            failures_24h: { type: 'integer' },
            queued: { type: 'integer' },
          },
        },
      },
      backups: {
        type: 'array',
        items: {
          type: 'object',
          required: ['kind'],
          properties: {
            kind: { type: 'string', enum: ['daily', 'weekly', 'restore_test'] },
            last_success_at: dateTime,
            last_failure_at: dateTime,
          },
        },
      },
    },
  },
  Company: {
    type: 'object',
    required: ['id', 'name_mm', 'status'],
    properties: {
      id: uuid,
      name_mm: { type: 'string' },
      name_en: nullableText,
      logo_url: nullableText,
      phone: nullableText,
      email: nullableText,
      address_mm: nullableText,
      address_en: nullableText,
      website_url: nullableText,
      social_links: { $ref: '#/components/schemas/SocialLinks' },
      status: { type: 'integer', enum: [0, 1] },
      updated_at: dateTime,
    },
  },
  Branch: {
    allOf: [
      { $ref: '#/components/schemas/BranchSummary' },
      {
        type: 'object',
        properties: {
          email: { type: ['string', 'null'] },
          address_mm: { type: ['string', 'null'] },
          address_en: { type: ['string', 'null'] },
          website_url: { type: ['string', 'null'] },
          social_links: { $ref: '#/components/schemas/SocialLinks' },
          latitude: { type: ['number', 'null'] },
          longitude: { type: ['number', 'null'] },
          location_radius_meters: { type: ['integer', 'null'] },
          map_url: { type: ['string', 'null'], format: 'uri' },
          active_employees: { type: 'integer' },
          created_at: dateTime,
          updated_at: dateTime,
        },
      },
    ],
  },
  BranchCreate: {
    type: 'object',
    required: ['code', 'name_mm'],
    properties: {
      code: { type: 'string', pattern: '^[A-Z0-9]{1,10}$' },
      ...BRANCH_MEMBERS,
      is_public: { type: 'boolean' },
    },
  },
  BranchUpdate: {
    type: 'object',
    properties: {
      ...BRANCH_MEMBERS,
      is_public: { type: 'boolean' },
      expected_updated_at: dateTime,
    },
  },
  // The inline request body of setBranchStatus (P1.BR.05).
  BranchStatusRequest: {
    type: 'object',
    required: ['status'],
    properties: {
      status: { type: 'integer', enum: [0, 1] },
      reason: { type: 'string', maxLength: 500 },
    },
  },
  // The 409 branch_in_use context of setBranchStatus — its description names the three counts
  // (v1.7, owner BR2); Part 1 gives it no schema of its own.
  BranchInUseContext: {
    type: 'object',
    required: ['open_bookings', 'open_sales', 'active_assignments'],
    properties: {
      open_bookings: { type: 'integer' },
      open_sales: { type: 'integer' },
      active_assignments: { type: 'integer' },
    },
  },
  BranchSummary: {
    type: 'object',
    required: ['id', 'code', 'name_mm', 'status', 'is_public'],
    properties: {
      id: uuid,
      code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      phone: { type: ['string', 'null'] },
      status: { type: 'integer', enum: [0, 1] },
      is_public: { type: 'boolean' },
    },
  },
  BranchAssignment: {
    type: 'object',
    required: ['id', 'branch', 'effective_from'],
    properties: {
      id: uuid,
      branch: { $ref: '#/components/schemas/BranchSummary' },
      effective_from: { type: 'string', format: 'date' },
      effective_to: { type: ['string', 'null'], format: 'date' },
    },
  },
  Grant: {
    type: 'object',
    required: ['code', 'scope_type', 'branch_ids'],
    properties: {
      code: { type: 'string' },
      scope_type: { type: 'integer', enum: [1, 2] },
      branch_ids: { type: 'array', items: uuid },
    },
  },
  EmployeeRef: {
    type: 'object',
    required: ['id', 'name_mm'],
    properties: {
      id: uuid,
      employee_code: { type: 'string' },
      name_mm: { type: 'string' },
      name_en: { type: ['string', 'null'] },
      photo_url: { type: ['string', 'null'] },
    },
  },
  // add-employee-management task 1.7 — the employee schemas and bodies of Part 1 v1.8 (owner EM2: the
  // limits the batch adds). `Warning` is Part 1's copy, with `items`, which the one shared schema
  // now carries (owner, 26/Nov/2026).
  UserAccess: {
    type: 'object',
    required: ['id', 'email', 'status'],
    properties: {
      id: uuid,
      email: { type: 'string', format: 'email' },
      status: { type: 'integer', enum: [0, 1, 2] },
      ui_language: { type: ['integer', 'null'], enum: [1, 2, null] },
      invited_at: { type: ['string', 'null'], format: 'date-time' },
      invite_last_sent_at: { type: ['string', 'null'], format: 'date-time' },
      activated_at: { type: ['string', 'null'], format: 'date-time' },
      last_login_at: { type: ['string', 'null'], format: 'date-time' },
      login_locked_until: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  RoleAssignment: {
    type: 'object',
    required: ['id', 'role', 'scope_type', 'branch_ids', 'assigned_at'],
    properties: {
      id: uuid,
      role: {
        type: 'object',
        required: ['id', 'name_mm'],
        properties: { id: uuid, name_mm: { type: 'string' }, name_en: nullableText },
      },
      scope_type: { type: 'integer', enum: [1, 2] },
      branch_ids: { type: 'array', items: uuid },
      assigned_at: dateTime,
      revoked_at: { type: ['string', 'null'], format: 'date-time' },
    },
  },
  EmployeeListItem: {
    allOf: [
      { $ref: '#/components/schemas/EmployeeRef' },
      {
        type: 'object',
        required: ['status', 'login_status', 'branches', 'roles'],
        properties: {
          phone: nullableText,
          status: { type: 'integer', enum: [0, 1, 2, 3] },
          login_status: { type: 'integer', enum: [0, 1, 2] },
          branches: { type: 'array', items: { $ref: '#/components/schemas/BranchSummary' } },
          roles: {
            type: 'array',
            items: {
              type: 'object',
              properties: { id: uuid, name_mm: { type: 'string' }, name_en: nullableText },
            },
          },
          join_date: { type: ['string', 'null'], format: 'date' },
        },
      },
    ],
  },
  Employee: {
    allOf: [
      { $ref: '#/components/schemas/EmployeeRef' },
      {
        type: 'object',
        required: [
          'status',
          'public_profile',
          'effective_show_own_earnings',
          'user',
          'branches',
          'roles',
          'created_at',
          'updated_at',
        ],
        properties: {
          phone: nullableText,
          join_date: { type: ['string', 'null'], format: 'date' },
          status: { type: 'integer', enum: [0, 1, 2, 3] },
          internal_notes: nullableText,
          public_profile: { type: 'boolean' },
          public_specialty_mm: textUpTo(200),
          public_specialty_en: textUpTo(200),
          public_rating: { type: ['number', 'null'], minimum: 1, maximum: 5, multipleOf: 0.5 },
          show_own_earnings: { type: ['boolean', 'null'] },
          effective_show_own_earnings: { type: 'boolean' },
          user: { $ref: '#/components/schemas/UserAccess' },
          branches: { type: 'array', items: { $ref: '#/components/schemas/BranchAssignment' } },
          roles: { type: 'array', items: { $ref: '#/components/schemas/RoleAssignment' } },
          sessions_count: { type: 'integer' },
          created_at: dateTime,
          updated_at: dateTime,
        },
      },
    ],
  },
  EmployeeCreate: {
    type: 'object',
    required: ['email', 'name_mm'],
    properties: {
      email: { type: 'string', format: 'email' },
      employee_code: textUpTo(100),
      name_mm: { type: 'string', maxLength: 255 },
      name_en: textUpTo(255),
      phone: textUpTo(50),
      join_date: { type: ['string', 'null'], format: 'date' },
      internal_notes: textUpTo(1000),
      branch_ids: { type: 'array', maxItems: 20, items: uuid },
      role_assignments: {
        type: 'array',
        maxItems: 10,
        items: {
          type: 'object',
          required: ['role_id', 'scope_type'],
          properties: {
            role_id: uuid,
            scope_type: { type: 'integer', enum: [1, 2] },
            branch_ids: { type: 'array', items: uuid },
          },
        },
      },
      send_invite: { type: 'boolean' },
    },
  },
  EmployeeUpdate: {
    type: 'object',
    properties: {
      employee_code: { type: 'string', maxLength: 100 },
      name_mm: { type: 'string', maxLength: 255 },
      name_en: textUpTo(255),
      phone: textUpTo(50),
      photo_attachment_id: { type: ['string', 'null'], format: 'uuid' },
      join_date: { type: ['string', 'null'], format: 'date' },
      internal_notes: textUpTo(1000),
      public_profile: { type: 'boolean' },
      public_specialty_mm: textUpTo(200),
      public_specialty_en: textUpTo(200),
      public_rating: { type: ['number', 'null'], minimum: 1, maximum: 5, multipleOf: 0.5 },
      show_own_earnings: { type: ['boolean', 'null'] },
      expected_updated_at: dateTime,
    },
  },
  Session: {
    type: 'object',
    required: ['id', 'login_method', 'created_at', 'last_seen_at', 'is_current'],
    properties: {
      id: uuid,
      device_label: nullableText,
      login_method: { type: 'integer', enum: [1, 2] },
      ip_address: nullableText,
      created_at: dateTime,
      last_seen_at: dateTime,
      is_current: { type: 'boolean' },
    },
  },
  Warning: {
    type: 'object',
    required: ['code'],
    properties: {
      code: { type: 'string' },
      params: { type: 'object', additionalProperties: true },
      items: { type: 'array', items: { type: 'object', additionalProperties: true } },
    },
  },
  // The inline request bodies of setEmployeeStatus, assignEmployeeBranch, endEmployeeBranch,
  // setEmployeePublicRating and revokeAllEmployeeSessions.
  EmployeeStatusRequest: {
    type: 'object',
    required: ['status'],
    properties: {
      status: { type: 'integer', enum: [0, 1, 2, 3] },
      effective_date: { type: 'string', format: 'date' },
      reason: { type: 'string', maxLength: 500 },
    },
  },
  BranchAssignRequest: {
    type: 'object',
    required: ['branch_id'],
    properties: { branch_id: uuid, effective_from: { type: 'string', format: 'date' } },
  },
  BranchEndRequest: {
    type: 'object',
    required: ['effective_to'],
    properties: { effective_to: { type: 'string', format: 'date' } },
  },
  PublicRatingRequest: {
    type: 'object',
    required: ['public_rating'],
    properties: {
      public_rating: { type: ['number', 'null'], minimum: 1, maximum: 5, multipleOf: 0.5 },
    },
  },
  RevokeAllRequest: {
    type: 'object',
    properties: { reason: { type: 'string', maxLength: 500 } },
  },
  MeResponse: {
    type: 'object',
    required: [
      'user',
      'employee',
      'grants',
      'branches_in_scope',
      'assigned_branch_ids',
      'effective',
      'settings',
      'system',
      'session',
    ],
    properties: {
      user: {
        type: 'object',
        required: ['id', 'email', 'status'],
        properties: {
          id: uuid,
          email: { type: 'string', format: 'email' },
          status: { type: 'integer', enum: [1, 2] },
          ui_language: { type: ['integer', 'null'], enum: [1, 2, null] },
          last_login_at: { type: ['string', 'null'], format: 'date-time' },
        },
      },
      employee: {
        allOf: [
          { $ref: '#/components/schemas/EmployeeRef' },
          { type: 'object', properties: { status: { type: 'integer', enum: [1] } } },
        ],
      },
      grants: { type: 'array', items: { $ref: '#/components/schemas/Grant' } },
      branches_in_scope: { type: 'array', items: { $ref: '#/components/schemas/BranchSummary' } },
      today_branch_id: { type: ['string', 'null'], format: 'uuid' },
      assigned_branch_ids: { type: 'array', items: uuid },
      effective: {
        type: 'object',
        required: ['show_own_earnings'],
        properties: { show_own_earnings: { type: 'boolean' } },
      },
      settings: { type: 'object', additionalProperties: true },
      system: {
        type: 'object',
        required: ['maintenance', 'server_time', 'default_language'],
        properties: {
          maintenance: { type: 'boolean' },
          server_time: dateTime,
          default_language: { type: 'integer', enum: [1, 2] },
        },
      },
      session: {
        type: 'object',
        required: ['id', 'created_at'],
        properties: { id: uuid, device_label: { type: ['string', 'null'] }, created_at: dateTime },
      },
    },
  },
};

// add-role-permission-matrix task 1.3 — Role, RoleCreate, Permission and the four inline bodies of
// P1.RL.04 / 05 and P1.EMP.11 / 11b, copied from Part 1 (OpenAPI 1.13.0: `Role`, `RoleCreate`,
// `Permission`; the request bodies of `patchRole`, `setRolePermissions`, `assignEmployeeRole` and
// `revokeEmployeeRole`). The limits the proposal adds (RM4) are asserted below.
const roleTexts = {
  name_mm: { type: 'string', maxLength: 100 },
  name_en: { type: ['string', 'null'], maxLength: 100 },
  description_mm: { type: ['string', 'null'], maxLength: 1000 },
  description_en: { type: ['string', 'null'], maxLength: 1000 },
};
const permissionCodesList = {
  type: 'array',
  maxItems: 500,
  items: { type: 'string', pattern: '^[a-z_]+\\.[a-z_]+(\\.[a-z_]+)?$' },
  uniqueItems: true,
};
Object.assign(PART1, {
  Role: {
    type: 'object',
    required: ['id', 'name_mm', 'status', 'permission_codes', 'active_assignments'],
    properties: {
      id: uuid,
      name_mm: { type: 'string' },
      name_en: nullableText,
      description_mm: nullableText,
      description_en: nullableText,
      status: { type: 'integer', enum: [0, 1] },
      permission_codes: { type: 'array', items: { type: 'string' } },
      active_assignments: { type: 'integer' },
      archived_at: { type: ['string', 'null'], format: 'date-time' },
      updated_at: dateTime,
    },
  },
  RoleCreate: {
    type: 'object',
    required: ['name_mm', 'permission_codes'],
    properties: {
      ...roleTexts,
      permission_codes: { ...permissionCodesList, items: { type: 'string' } },
    },
  },
  RoleUpdate: { type: 'object', properties: roleTexts },
  RolePermissionsRequest: {
    type: 'object',
    required: ['permission_codes'],
    properties: { permission_codes: permissionCodesList },
  },
  Permission: {
    type: 'object',
    required: ['code', 'module', 'action', 'kind', 'level'],
    properties: {
      code: { type: 'string' },
      module: { type: 'string' },
      action: { type: 'string' },
      kind: { type: 'string', enum: ['crud', 'special'] },
      level: { type: 'string', enum: ['company', 'branch', 'mixed', 'shared', 'private'] },
      description: nullableText,
    },
  },
  RoleAssignRequest: {
    type: 'object',
    required: ['role_id', 'scope_type'],
    properties: {
      role_id: uuid,
      scope_type: { type: 'integer', enum: [1, 2] },
      branch_ids: { type: 'array', items: uuid, minItems: 1, maxItems: 20 },
    },
  },
  RoleRevokeRequest: {
    type: 'object',
    properties: { reason: { type: 'string', maxLength: 500 } },
  },
});

const document = buildOpenApiDocument('0.1.0');
const generated = (document.components as { schemas: Record<string, Schema> }).schemas;

function deref(schema: Schema, components: Record<string, Schema>): Schema {
  if (typeof schema.$ref === 'string') {
    const target = components[schema.$ref.split('/').pop() as string];
    if (target === undefined) throw new Error(`unresolved ${schema.$ref}`);
    return deref(target, components);
  }
  if (Array.isArray(schema.allOf)) {
    // allOf of objects → one object with the union of members and required lists.
    const parts = (schema.allOf as Schema[]).map((part) => deref(part, components));
    return {
      type: 'object',
      required: parts.flatMap((part) => (part.required as string[] | undefined) ?? []),
      properties: Object.assign({}, ...parts.map((part) => part.properties ?? {})) as Schema,
    };
  }
  return schema;
}

/** The non-null branch of `anyOf [X, null]`, else the schema itself. */
function valueBranch(schema: Schema): Schema {
  if (!Array.isArray(schema.anyOf)) return schema;
  return (schema.anyOf as Schema[]).find((branch) => branch.type !== 'null') ?? schema;
}

const BOUNDS = ['maxLength', 'minimum', 'maximum', 'maxItems', 'multipleOf'] as const;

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

/** `enum`, or `const` — Zod writes a one-value enum as `const`. */
function enumOf(schema: Schema): unknown[] | undefined {
  const values = Array.isArray(schema.anyOf)
    ? (schema.anyOf as Schema[]).flatMap((branch) => enumOf(branch) ?? [])
    : 'const' in schema
      ? [schema.const]
      : (schema.enum as unknown[] | undefined);
  return values?.filter((value) => value !== null).sort();
}

/** Every member of Part 1 with its type, format and enum; no member Part 1 does not have. */
function expectParity(part1In: Schema, generatedIn: Schema, path: string): void {
  const part1 = deref(part1In, PART1);
  const actual = deref(generatedIn, generated);
  expect(typesOf(actual), `${path} type`).toStrictEqual(typesOf(part1));
  if (part1.format !== undefined) expect(formatOf(actual), `${path} format`).toBe(part1.format);
  if (part1.enum !== undefined) expect(enumOf(actual), `${path} enum`).toStrictEqual(enumOf(part1));
  for (const bound of BOUNDS) {
    if (part1[bound] !== undefined)
      expect(valueBranch(actual)[bound], `${path} ${bound}`).toBe(part1[bound]);
  }
  if (part1.items !== undefined)
    expectParity(part1.items as Schema, actual.items as Schema, `${path}[]`);
  if (part1.properties === undefined) return;

  // A Part 1 object without a `required` list (SocialLinks) requires no member.
  expect(actual.required ?? [], `${path} required`).toEqual(
    expect.arrayContaining((part1.required as string[] | undefined) ?? []),
  );
  const expected = part1.properties as Record<string, Schema>;
  const members = actual.properties as Record<string, Schema>;
  expect(Object.keys(members).sort(), `${path} members`).toStrictEqual(
    Object.keys(expected).sort(),
  );
  for (const [name, member] of Object.entries(expected))
    expectParity(member, members[name] as Schema, `${path}.${name}`);
}

describe('generated response schemas = OpenAPI Part 1 (task 1.6 · design D15)', () => {
  it.each(['MeResponse', 'Grant', 'BranchSummary', 'BranchAssignment', 'Company', 'SocialLinks'])(
    '%s',
    (name) => {
      expect(generated[name], name).toBeDefined();
      expectParity(PART1[name] as Schema, generated[name] as Schema, name);
    },
  );
});

describe('add-branch-management task 1.7 — the branch schemas = OpenAPI Part 1 v1.7', () => {
  it.each(['Branch', 'BranchInUseContext'])('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PART1[name] as Schema, generated[name] as Schema, name);
  });

  it.each(['BranchCreate', 'BranchUpdate', 'BranchStatusRequest'])(
    '%s — members, types, bounds and exactly the required list of Part 1',
    (name) => {
      const part1 = PART1[name] as Schema;
      const actual = generated[name] as Schema;
      expect(actual, name).toBeDefined();
      expectParity(part1, actual, name);
      expect([...((actual.required as string[] | undefined) ?? [])].sort(), name).toStrictEqual(
        [...((part1.required as string[] | undefined) ?? [])].sort(),
      );
    },
  );

  it('BranchUpdate has no code member (owner BR1)', () => {
    expect(Object.keys(generated.BranchUpdate?.properties as object)).not.toContain('code');
  });

  // Zod states a pattern as a format check, so each Part 1 pattern is compared by sample values: the
  // schema accepts a value exactly when Part 1's pattern matches it.
  const samples = {
    code: ['B4', 'PX12345678', 'PX123456789', 'b4', 'B-4', '', 'B 4'],
    link: [
      'https://facebook.com/point3',
      'http://point.example',
      'javascript:alert(1)',
      'ftp://point.example',
      'point4.example',
      'mailto:point@point.test',
    ],
  };
  const accepts = (schema: z.ZodType, value: string) => schema.safeParse(value).success;
  const member = (shape: Record<string, z.ZodType>, name: string) => {
    const found = shape[name];
    if (found === undefined) throw new Error(`no member ${name}`);
    return found;
  };

  it('BranchCreate.code follows ^[A-Z0-9]{1,10}$', () => {
    const pattern = new RegExp(
      (PART1.BranchCreate?.properties as Record<string, Schema>).code?.pattern as string,
    );
    for (const value of samples.code)
      expect(accepts(member(branchCreateSchema.shape, 'code'), value), value).toBe(
        pattern.test(value),
      );
  });

  it.each([
    ['BranchCreate', branchCreateSchema.shape, ['website_url', 'map_url']],
    ['BranchUpdate', branchUpdateSchema.shape, ['website_url', 'map_url']],
    ['SocialLinks', socialLinksSchema.shape, ['facebook', 'tiktok', 'instagram', 'youtube']],
  ] as const)('%s links follow ^https?://', (name, shape, members) => {
    for (const link of members) {
      const pattern = new RegExp(
        ((PART1[name]?.properties as Record<string, Schema>)[link] as Schema).pattern as string,
      );
      for (const value of samples.link)
        expect(accepts(member(shape, link), value), `${link} ${value}`).toBe(pattern.test(value));
    }
  });

  it('SocialLinks.other[].url follows ^https?://, and the status body takes 0 and 1 only', () => {
    const url = socialLinksSchema.shape.other.unwrap().element.shape.url;
    for (const value of samples.link)
      expect(accepts(url, value), value).toBe(/^https?:\/\//.test(value));
    for (const status of [0, 1])
      expect(branchStatusSchema.safeParse({ status }).success).toBe(true);
    expect(branchStatusSchema.safeParse({ status: 2 }).success).toBe(false);
  });
});

describe('add-employee-management task 1.7 — the employee schemas = OpenAPI Part 1 v1.8', () => {
  // One shared `Warning` (owner, 26/Nov/2026): Part 1's copy, with `items`, is the generated one.
  const generatedName = (name: string) => name;

  it.each(['UserAccess', 'RoleAssignment', 'EmployeeListItem', 'Employee', 'Session', 'Warning'])(
    '%s',
    (name) => {
      const actual = generated[generatedName(name)];
      expect(actual, name).toBeDefined();
      expectParity(PART1[name] as Schema, actual as Schema, name);
    },
  );

  it.each([
    'EmployeeCreate',
    'EmployeeUpdate',
    'EmployeeStatusRequest',
    'BranchAssignRequest',
    'BranchEndRequest',
    'PublicRatingRequest',
    'RevokeAllRequest',
  ])('%s — members, types, bounds and exactly the required list of Part 1', (name) => {
    const part1 = PART1[name] as Schema;
    const actual = generated[name] as Schema;
    expect(actual, name).toBeDefined();
    expectParity(part1, actual, name);
    expect([...((actual.required as string[] | undefined) ?? [])].sort(), name).toStrictEqual(
      [...((part1.required as string[] | undefined) ?? [])].sort(),
    );
  });

  it('the limits the batch adds (EM2) are in the document: notes 1,000, 20 branches, 10 roles', () => {
    const create = (generated.EmployeeCreate as Schema).properties as Record<string, Schema>;
    const update = (generated.EmployeeUpdate as Schema).properties as Record<string, Schema>;
    const notes = (member: Schema | undefined) =>
      valueBranch(member as Schema).maxLength as number | undefined;
    expect(notes(create.internal_notes)).toBe(1000);
    expect(notes(update.internal_notes)).toBe(1000);
    expect(create.branch_ids?.maxItems).toBe(20);
    expect(create.role_assignments?.maxItems).toBe(10);
  });

  it('EmployeeUpdate has no email, status or user_id member', () => {
    const members = Object.keys((generated.EmployeeUpdate as Schema).properties as object);
    for (const name of ['email', 'status', 'user_id']) expect(members).not.toContain(name);
  });

  it('the check bites: a rating without its step fails', () => {
    const employee = generated.Employee as Schema;
    const members = employee.properties as Record<string, Schema>;
    const broken = {
      ...employee,
      properties: {
        ...members,
        public_rating: { type: ['number', 'null'], minimum: 1, maximum: 5 },
      },
    };
    expect(() => {
      expectParity(PART1.Employee as Schema, broken, 'Employee');
    }).toThrow(/Employee\.public_rating multipleOf/);
  });

  it('the Part 1 pattern of the create: the e-mail is an address, the role scope is 1 or 2', () => {
    expect(employeeCreateSchema.safeParse({ email: 'lin.point.test', name_mm: 'x' }).success).toBe(
      false,
    );
    expect(employeeCreateSchema.safeParse({ email: 'lin@point.test', name_mm: 'x' }).success).toBe(
      true,
    );
    const roleItem = { role_id: '0199a3f2-0000-7000-8002-000000000001' };
    const branchId = '0199a3f2-0000-7000-8001-000000000001';
    for (const [scope_type, ok] of [
      [1, true],
      [2, true],
      [0, false],
      [3, false],
    ] as const) {
      expect(
        employeeCreateSchema.safeParse({
          email: 'lin@point.test',
          name_mm: 'x',
          // scope 2 names its branches (organization spec, "role_assignments": `branch_ids` required, at least 1)
          role_assignments: [
            { ...roleItem, scope_type, ...(scope_type === 2 ? { branch_ids: [branchId] } : {}) },
          ],
        }).success,
        String(scope_type),
      ).toBe(ok);
    }
  });
});

describe('add-jobs-panel task 2.6 — GET /system/jobs = OpenAPI Part 1 (P1.SYS.05)', () => {
  it('SystemJobs', () => {
    expectParity(PART1.SystemJobs as Schema, generated.SystemJobs as Schema, 'SystemJobs');
  });

  it('the operation is systemJobs, answers 200 SystemJobs and lists 401 and 403', () => {
    const paths = document.paths as Record<string, Record<string, Schema>>;
    const get = paths['/system/jobs']?.get as Schema;
    expect(get.operationId).toBe('systemJobs');
    expect(get['x-permission']).toBe('settings.view+ with company scope');
    const responses = get.responses as Record<string, Schema>;
    expect(Object.keys(responses).sort()).toStrictEqual(['200', '401', '403']);
    expect((responses['200']?.content as Schema)['application/json'] as Schema).toStrictEqual({
      schema: { $ref: '#/components/schemas/SystemJobs' },
    });
  });
});

describe('add-role-permission-matrix task 1.3 — the role schemas = OpenAPI Part 1 v1.13', () => {
  it.each(['Role', 'Permission'])('%s', (name) => {
    expect(generated[name], name).toBeDefined();
    expectParity(PART1[name] as Schema, generated[name] as Schema, name);
  });

  it.each([
    'RoleCreate',
    'RoleUpdate',
    'RolePermissionsRequest',
    'RoleAssignRequest',
    'RoleRevokeRequest',
  ])('%s — members, types, bounds and exactly the required list of Part 1', (name) => {
    const part1 = PART1[name] as Schema;
    const actual = generated[name] as Schema;
    expect(actual, name).toBeDefined();
    expectParity(part1, actual, name);
    expect([...((actual.required as string[] | undefined) ?? [])].sort(), name).toStrictEqual(
      [...((part1.required as string[] | undefined) ?? [])].sort(),
    );
  });

  it('the limits the batch adds (RM4) are in the document: 1,000 · 500 · 20 · 500', () => {
    const create = (generated.RoleCreate as Schema).properties as Record<string, Schema>;
    const assign = (generated.RoleAssignRequest as Schema).properties as Record<string, Schema>;
    const revoke = (generated.RoleRevokeRequest as Schema).properties as Record<string, Schema>;
    expect(valueBranch(create.description_en as Schema).maxLength).toBe(1000);
    expect(create.permission_codes?.maxItems).toBe(500);
    expect(assign.branch_ids?.maxItems).toBe(20);
    expect(revoke.reason?.maxLength).toBe(500);
  });

  it('the permission-code pattern of Part 1 is the schema pattern: a code is accepted exactly when it matches', () => {
    const pattern = new RegExp(
      (
        (
          (PART1.RolePermissionsRequest?.properties as Record<string, Schema>)
            .permission_codes as Schema
        ).items as Schema
      ).pattern as string,
    );
    for (const code of [
      'employee.view',
      'report_sales.view',
      'a.b.c',
      'Employee.view',
      'employee',
      'employee.view ',
      'a.b.c.d',
      '',
    ]) {
      expect(rolePermissionsSchema.safeParse({ permission_codes: [code] }).success, code).toBe(
        pattern.test(code),
      );
    }
  });
});
