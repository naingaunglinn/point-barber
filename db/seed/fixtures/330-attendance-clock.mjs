// Fixture module 330 — the clock fixtures of add-attendance-clock (task 1.2 · API Part 5 §14 · ADR-012 ·
// docs/plan/spec-fixtures.md §9): `attendance_qr.view` and `attendance_qr.create` on the fixture Manager
// role (Ma Hnin holds them for B3, Ko Zaw for B1; the Barber role gets none — `attendance_qr.delete`
// stays with the Admin), and the coordinates of B1 and B3 with radius 100 m so a clock-in has a
// distance to measure (B2 stays without — "a branch without coordinates" scenario). The base seed gives
// the codes to the Manager role it creates; a development database whose roles were created earlier
// had none, and roles are never re-seeded (D-ROLE-09), so this module adds the missing links — and on a
// fresh database adds nothing. A branch that already has coordinates is left as it is. Idempotent.
// Development and test data only.
import { MANAGER_ATTENDANCE_QR_CODES } from '../../../packages/shared/src/permissions/seed-codes.ts';
import { FIXTURE_IDS, fixtureRowId } from '../../../packages/shared/src/testing/fixture-ids.ts';

export const GRANTS = [{ role: 'Manager', codes: MANAGER_ATTENDANCE_QR_CODES }];

/** The branch positions of the clock scenarios (spec "At the door": B3 16.8000000, 96.1500000). */
export const BRANCH_POSITIONS = [
  { code: 'B1', id: FIXTURE_IDS.branches.B1, latitude: '16.7800000', longitude: '96.1600000' },
  { code: 'B3', id: FIXTURE_IDS.branches.B3, latitude: '16.8000000', longitude: '96.1500000' },
];
export const RADIUS_METERS = 100;

/**
 * The `role_permissions` row numbers of this module: 330 × 100 + n, a block of its own (see module 310; 320 is add-commission-plans).
 */
export const FIRST_ROW = 330 * 100 + 1;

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
  for (const branch of BRANCH_POSITIONS) {
    await db.query(
      `UPDATE branches
       SET latitude = $2::numeric, longitude = $3::numeric, location_radius_meters = $4, updated_at = now()
       WHERE id = $1::uuid AND latitude IS NULL AND longitude IS NULL`,
      [branch.id, branch.latitude, branch.longitude, RADIUS_METERS],
    );
  }
}
