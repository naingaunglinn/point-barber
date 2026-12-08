import { z } from 'zod';

import { ErrorCode, FieldIssueCode } from '../constants/error-codes.js';
import {
  PERMISSION_CODES_MAX,
  PERMISSION_CODE_MAX,
  ROLE_BRANCHES_MAX,
  ROLE_DESCRIPTION_MAX,
  ROLE_NAME_MAX,
  ROLE_REASON_MAX,
} from '../constants/roles.js';
import { RoleStatus, ScopeType } from '../constants/status.js';
import { permissionKindSchema, permissionLevelSchema } from '../permissions/schema.js';
import { isZawgyi } from '../text/zawgyi.js';
import { roleAssignmentSchema } from './employees.js';
import type { FieldError } from './problem.js';
import { codeOf, wireDateTime } from './wire.js';

// add-role-permission-matrix — P1.PERM.01 · P1.RL.01 – 06 · P1.EMP.10 / 11 / 11b (API Part 1 §11b ·
// OpenAPI Part 1 `Role` / `RoleCreate` / `Permission` / `RoleAssignment` · design D6 / D7 · owners RM4 /
// RM9 / RM11). Request bodies are plain z.object, so an unknown member (a `permission_codes` in a PATCH)
// is stripped (CG-API-03). They hold no default or transform, so absent and null stay apart;
// normalizeRoleMembers() runs after parsing, and the Zawgyi check (roleZawgyiFields) after that.

/** `^[a-z_]+\.[a-z_]+(\.[a-z_]+)?$` — the pattern of OpenAPI `setRolePermissions`. */
const PERMISSION_CODE_PATTERN = /^[a-z_]+\.[a-z_]+(\.[a-z_]+)?$/;

/** A permission code as the catalogue spells it; an unknown one is `permission_unknown` (service). */
const permissionCode = z.string().max(PERMISSION_CODE_MAX).regex(PERMISSION_CODE_PATTERN);

/** At most 500 codes, each once (OpenAPI `uniqueItems`, RM4): a repeat is `invalid_value`. */
const permissionCodes = z
  .array(permissionCode)
  .max(PERMISSION_CODES_MAX)
  .superRefine((codes, ctx) => {
    if (new Set(codes).size !== codes.length) {
      ctx.addIssue({ code: 'invalid_value', values: [], input: codes, path: [] });
    }
  });

/** A trimmed text of at most `max` characters, or null. */
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

/** 1 – 100 characters after trimming (`roles.name_mm varchar(100)`, NOT NULL — D-DB-04). */
const nameMm = z.string().trim().min(1).max(ROLE_NAME_MAX);

/** P1.RL.02 body — OpenAPI `RoleCreate`. */
export const roleCreateSchema = z.object({
  name_mm: nameMm,
  name_en: optionalText(ROLE_NAME_MAX),
  description_mm: optionalText(ROLE_DESCRIPTION_MAX),
  description_en: optionalText(ROLE_DESCRIPTION_MAX),
  permission_codes: permissionCodes,
});

/**
 * P1.RL.04 body: every member optional (API-SHAPE-04); `name_mm` is never null (`invalid_type`); no
 * `permission_codes`, so a sent one is stripped; an empty body is valid and changes nothing.
 */
export const roleUpdateSchema = z.object({
  name_mm: nameMm.optional(),
  name_en: optionalText(ROLE_NAME_MAX),
  description_mm: optionalText(ROLE_DESCRIPTION_MAX),
  description_en: optionalText(ROLE_DESCRIPTION_MAX),
});

/** P1.RL.05 body — the whole set (an empty set is valid). */
export const rolePermissionsSchema = z.object({ permission_codes: permissionCodes });

/**
 * P1.EMP.11 body (F-P1-02 · RM11): `scope_type` 2 needs 1 – 20 distinct branch ids (`too_small` when
 * none), 1 needs none (`invalid_value` on `branch_ids` when a list is sent).
 */
export const roleAssignSchema = z
  .object({
    role_id: z.uuid(),
    scope_type: z.literal([ScopeType.COMPANY, ScopeType.BRANCHES]),
    branch_ids: z.array(z.uuid()).max(ROLE_BRANCHES_MAX).optional(),
  })
  .superRefine((value, ctx) => {
    const ids = value.branch_ids;
    if (value.scope_type === ScopeType.BRANCHES) {
      if (ids === undefined || ids.length === 0) {
        ctx.addIssue({
          code: 'too_small',
          origin: 'array',
          minimum: 1,
          input: ids,
          path: ['branch_ids'],
        });
      } else if (new Set(ids).size !== ids.length) {
        ctx.addIssue({ code: 'invalid_value', values: [], input: ids, path: ['branch_ids'] });
      }
    } else if (ids !== undefined) {
      ctx.addIssue({ code: 'invalid_value', values: [], input: ids, path: ['branch_ids'] });
    }
  });

/** P1.EMP.11b body — the optional reason (audit only); the body itself may be absent. */
export const roleRevokeSchema = z.object({
  reason: z.string().trim().max(ROLE_REASON_MAX).optional(),
});

/** P1.RL.01 query: `include_archived` `true` / `false`, default false (OpenAPI `listRoles`). */
export const roleListQuerySchema = z.object({
  include_archived: z.stringbool({ truthy: ['true'], falsy: ['false'] }).default(false),
});

export type RoleCreateBody = z.infer<typeof roleCreateSchema>;
export type RoleUpdateBody = z.infer<typeof roleUpdateSchema>;
export type RolePermissionsBody = z.infer<typeof rolePermissionsSchema>;
export type RoleAssignBody = z.infer<typeof roleAssignSchema>;
export type RoleRevokeBody = z.infer<typeof roleRevokeSchema>;
export type RoleListQuery = z.infer<typeof roleListQuerySchema>;

/** The text members of a role body (`name_mm` … `description_en`). */
export type RoleTextMembers = {
  /** Never null: a role always has its Myanmar name (RM9). */
  readonly name_mm?: string;
  readonly name_en?: string | null;
  readonly description_mm?: string | null;
  readonly description_en?: string | null;
};

/**
 * The text members of a body with a blank optional text turned to NULL (RM9); the strings are already
 * trimmed by the schema. Only the members that are present are returned: an absent member stays absent
 * (a PATCH leaves it alone), a sent `null` stays null.
 */
export function normalizeRoleMembers(body: RoleTextMembers): RoleTextMembers {
  const blankToNull = (value: string | null): string | null => (value === '' ? null : value);
  return {
    ...(body.name_mm === undefined ? {} : { name_mm: body.name_mm }),
    ...(body.name_en === undefined ? {} : { name_en: blankToNull(body.name_en) }),
    ...(body.description_mm === undefined
      ? {}
      : { description_mm: blankToNull(body.description_mm) }),
    ...(body.description_en === undefined
      ? {}
      : { description_en: blankToNull(body.description_en) }),
  };
}

const ZAWGYI_MEMBERS = ['name_mm', 'name_en', 'description_mm', 'description_en'] as const;

/** Every text member typed in Zawgyi, one `errors[]` item each (`zawgyi_text`, RM9 · API-SHAPE-05). */
export function roleZawgyiFields(members: RoleTextMembers): FieldError[] {
  const fields: FieldError[] = [];
  for (const member of ZAWGYI_MEMBERS) {
    const value = members[member];
    if (typeof value === 'string' && isZawgyi(value)) {
      fields.push({ field: member, code: ErrorCode.ZAWGYI_TEXT });
    }
  }
  return fields;
}

/** `{ field: 'permission_codes', code: 'permission_unknown', params: { codes } }` (RM4). */
export function permissionUnknownError(codes: readonly string[]): FieldError {
  return {
    field: 'permission_codes',
    code: FieldIssueCode.PERMISSION_UNKNOWN,
    params: { codes: [...codes] },
  };
}

// Responses — OpenAPI Part 1 `Role` / `Permission`. Strict objects: a member that is not listed here
// never reaches the wire (API-DATA-10).

/** OpenAPI Part 1 `Role` (P1.RL.01 – 06). */
export const roleSchema = z.strictObject({
  id: z.uuid(),
  name_mm: z.string(),
  name_en: z.string().nullable(),
  description_mm: z.string().nullable(),
  description_en: z.string().nullable(),
  status: codeOf(RoleStatus),
  permission_codes: z.array(z.string()),
  active_assignments: z.int().min(0),
  archived_at: wireDateTime.nullable(),
  updated_at: wireDateTime,
});

/** OpenAPI Part 1 `Permission` (P1.PERM.01): `kind` and `level` come from `permissions.json`. */
export const permissionSchema = z.strictObject({
  code: z.string(),
  module: z.string(),
  action: z.string(),
  kind: permissionKindSchema,
  level: permissionLevelSchema,
  description: z.string().nullable(),
});

export type RoleDto = z.infer<typeof roleSchema>;
export type PermissionDto = z.infer<typeof permissionSchema>;
export type RoleAssignmentView = z.infer<typeof roleAssignmentSchema>;

/** The one mapper of a `Role`: every member named, so a new column never reaches the wire (D7). */
export function toRole(source: RoleDto): RoleDto {
  return roleSchema.parse({
    id: source.id,
    name_mm: source.name_mm,
    name_en: source.name_en,
    description_mm: source.description_mm,
    description_en: source.description_en,
    status: source.status,
    permission_codes: source.permission_codes,
    active_assignments: source.active_assignments,
    archived_at: source.archived_at,
    updated_at: source.updated_at,
  });
}

/** The one mapper of a `Permission`. */
export function toPermission(source: PermissionDto): PermissionDto {
  return permissionSchema.parse({
    code: source.code,
    module: source.module,
    action: source.action,
    kind: source.kind,
    level: source.level,
    description: source.description,
  });
}

/** The one mapper of a `RoleAssignment` (P1.EMP.10 / 11 / 11b). */
export function toRoleAssignment(source: RoleAssignmentView): RoleAssignmentView {
  return roleAssignmentSchema.parse({
    id: source.id,
    role: {
      id: source.role.id,
      name_mm: source.role.name_mm,
      name_en: source.role.name_en,
    },
    scope_type: source.scope_type,
    branch_ids: source.branch_ids,
    assigned_at: source.assigned_at,
    revoked_at: source.revoked_at,
  });
}
