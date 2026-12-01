// Fixture module 320 — the two test roles of add-commission-plans design D10 (docs/plan/spec-fixtures.md):
// "Commission editor" (the five `commission.*` codes) and "Commission viewer" (`commission.view`). The roles
// are written without an assignment: the seed Manager and Barber hold no commission code, and a scenario
// gives a person the role at B1 or at company scope (apps/api/test/helpers/commission-roles.ts). The
// base seed writes the Point plan, not this module. Development and test data only.
import { FIXTURE_IDS, fixtureRowId } from '../../../packages/shared/src/testing/fixture-ids.ts';

export const ROLES = [
  {
    key: 'COMMISSION_EDITOR',
    name: 'Commission editor',
    codes: [
      'commission.view',
      'commission.create',
      'commission.update',
      'commission.delete',
      'commission.assign',
    ],
  },
  { key: 'COMMISSION_VIEWER', name: 'Commission viewer', codes: ['commission.view'] },
];

/** The codes each role holds, in the shape of the `GRANTS` of the other modules. */
export const GRANTS = ROLES.map(({ name, codes }) => ({ role: name, codes }));

/**
 * The `role_permissions` row numbers of this module: 320 × 100 + n, a block of its own (as modules 100,
 * 190 and 310), so they never meet the rows of another module.
 */
export const FIRST_ROW = 320 * 100 + 1;

/**
 * @param {{
 *   query: (sql: string, values: unknown[]) => Promise<unknown>,
 *   rows: (sql: string, values: unknown[]) => Promise<Record<string, unknown>[]>,
 * }} db
 */
export async function seed(db, { companyId }) {
  let row = FIRST_ROW;
  for (const role of ROLES) {
    const roleId = FIXTURE_IDS.roles[role.key];
    await db.query(
      `INSERT INTO roles (id, company_id, name_mm, name_en)
       VALUES ($1::uuid, $2::uuid, $3, $3)
       ON CONFLICT (id) DO NOTHING`,
      [roleId, companyId, role.name],
    );
    for (const code of role.codes) {
      await db.query(
        `INSERT INTO role_permissions (id, role_id, permission_id)
         SELECT $1::uuid, $2::uuid, p.id
         FROM permissions p
         WHERE p.code = $3 AND p.archived_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM role_permissions rp WHERE rp.role_id = $2::uuid AND rp.permission_id = p.id)
         ON CONFLICT (id) DO NOTHING`,
        [fixtureRowId('role_permissions', row), roleId, code],
      );
      row += 1;
    }
  }
}
