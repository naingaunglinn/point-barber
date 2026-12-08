// add-role-permission-matrix — the bounds no locked source gives (owner RM4, ★ A) and the ones the DB
// columns give. CG-API-03 and CG-PERF-02 need a bound on every string, array and `findMany`.

/** `roles.name_mm` / `name_en` are varchar(100) (DB Part 1 v3.4 · OpenAPI `RoleCreate`). */
export const ROLE_NAME_MAX = 100;
/** `description_mm` / `description_en`: the free-text bound of the proposal (RM4). */
export const ROLE_DESCRIPTION_MAX = 1000;
/** `permission_codes` of a create and of a set replacement (RM4). */
export const PERMISSION_CODES_MAX = 500;
/** `permissions.code` is varchar(200). */
export const PERMISSION_CODE_MAX = 200;
/** `branch_ids` of one assignment (RM4, as EM2). */
export const ROLE_BRANCHES_MAX = 20;
/** `reason` of a revoke (OpenAPI P1.EMP.11b). */
export const ROLE_REASON_MAX = 500;
/** The role list is one bounded `findMany` (RM4). */
export const ROLE_LIST_MAX = 500;
/** The last-admin query reads at most this many unrevoked company-scope assignments (RM4). */
export const COMPANY_SCOPE_ASSIGNMENTS_MAX = 1000;
/** The holders of a role whose users get `session.updated` (RM4 · RM12). */
export const ROLE_HOLDERS_MAX = 1000;
/** The catalogue read is one bounded `findMany`; `permissions.json` holds about 250 codes by Part 8. */
export const PERMISSION_LIST_MAX = 1000;
