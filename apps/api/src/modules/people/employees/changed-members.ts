import type { EmployeeRow, EmployeeWrite } from '../repositories/employee-write.repository.js';

// What "changed" means for an employee update (API-AUD-01 · P1-RULE-10 · API-IDEM-01 · design D4), and
// the stale check (API-IDEM-04). Pure functions — table-tested (CG-TEST-02).

/** The members in the order of `employeeUpdateSchema`. */
export const MEMBERS = [
  'employee_code',
  'name_mm',
  'name_en',
  'phone',
  'join_date',
  'internal_notes',
  'public_profile',
  'public_specialty_mm',
  'public_specialty_en',
  'public_rating',
  'show_own_earnings',
] as const satisfies readonly (keyof EmployeeWrite)[];

export type Member = (typeof MEMBERS)[number];

export interface ChangedMember {
  readonly member: Member;
  readonly before: unknown;
  readonly after: unknown;
}

/**
 * The members of `write` whose value differs from the stored one; a member not sent never does. Both
 * sides are already normalised (trimmed text, `join_date` as a date, `phone` as stored), so a value
 * equal to the stored one writes nothing.
 */
export function changedMembers(stored: EmployeeRow, write: EmployeeWrite): ChangedMember[] {
  return MEMBERS.filter(
    (member) => write[member] !== undefined && write[member] !== stored[member],
  ).map((member) => ({ member, before: stored[member], after: write[member] }));
}

/** The stale check of `expected_updated_at` (design D4): equal to the millisecond. */
export function sameMillisecond(stored: Date, expected: string): boolean {
  return stored.getTime() === new Date(expected).getTime();
}
