// Fixture module 210 — the four CRUD purchase codes on the fixture Manager role (API Part 6 §10 · D-ROLE-09 ·
// add-purchases design D13 · owner D2): the base seed gives them to the roles it creates; a development database
// whose roles were created before this change had none, and roles are never re-seeded (D-ROLE-09), so this module
// adds the missing links — and on a fresh database adds nothing. `purchase.post` stays with the Admin (the
// catalogue sync). No purchase row is seeded: stock enters only through `StockLedger.post` (D-STK-06), so the
// scenario purchases come from the test builders. Development and test data only (`pnpm db:seed` refuses production).
import { MANAGER_PART6_PURCHASE_CODES } from '../../../packages/shared/src/permissions/seed-codes.ts';
import { fixtureRowId } from '../../../packages/shared/src/testing/fixture-ids.ts';

export const GRANTS = [{ role: 'Manager', codes: MANAGER_PART6_PURCHASE_CODES }];

/**
 * The `role_permissions` row numbers of this module: 210 × 100 + n, a block of its own (as modules 100, 190, 200,
 * 220 and 310), so they never meet the rows of another module.
 */
export const FIRST_ROW = 210 * 100 + 1;

/**
 * @param {{
 *   query: (sql: string, values: unknown[]) => Promise<unknown>,
 *   rows: (sql: string, values: unknown[]) => Promise<Record<string, unknown>[]>,
 * }} db
 */
export async function seed(db, { companyId }) {
  let row = FIRST_ROW;
  for (const grant of GRANTS) {
    for (const code of grant.codes) {
      await db.query(
        `INSERT INTO role_permissions (id, role_id, permission_id)
         SELECT $1::uuid, r.id, p.id
         FROM roles r, permissions p
         WHERE r.company_id = $2::uuid AND r.name_en = $3 AND r.archived_at IS NULL
           AND p.code = $4 AND p.archived_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM role_permissions rp WHERE rp.role_id = r.id AND rp.permission_id = p.id)
         ON CONFLICT (id) DO NOTHING`,
        [fixtureRowId('role_permissions', row), companyId, grant.role, code],
      );
      row += 1;
    }
  }
}
