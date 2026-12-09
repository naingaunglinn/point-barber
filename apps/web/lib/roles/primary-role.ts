import type { RoleAssignmentDto } from '@point/shared';

/**
 * The primary role of a person (spec "The employee list filters by role and the user menu names the primary role" ·
 * owner RM7 · AD-NAV-07): the role of the unrevoked assignment with the earliest `assigned_at`, ties by `id`;
 * null when the person holds none. `assigned_at` is one fixed-offset wire format, so text order is time order.
 */
export function primaryAssignment(
  assignments: readonly RoleAssignmentDto[],
): RoleAssignmentDto | null {
  const held = assignments.filter((assignment) => assignment.revoked_at === null);
  const sorted = [...held].sort(
    (a, b) => a.assigned_at.localeCompare(b.assigned_at) || a.id.localeCompare(b.id),
  );
  return sorted[0] ?? null;
}
