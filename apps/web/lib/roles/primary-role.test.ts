import { describe, expect, it } from 'vitest';

import { PICKED, assignmentOf } from '../../test/fixtures/role-assignments';
import { primaryAssignment } from './primary-role';

// add-role-permission-matrix task 9.3 — owner RM7: the primary role is the earliest unrevoked assignment, ties by id.
describe('add-role-permission-matrix · the primary role', () => {
  const barber = assignmentOf(PICKED.barber, { assigned_at: '2026-09-01T09:00:00.000+06:30' });
  const manager = assignmentOf(PICKED.manager, { assigned_at: '2026-10-05T09:00:00.000+06:30' });

  it('Scenario: Barber (01/Sep) and Manager (05/Oct) — Barber', () => {
    expect(primaryAssignment([manager, barber])?.role.name_en).toBe('Barber');
  });

  it('a revoked assignment never counts, however early', () => {
    const revoked = { ...barber, revoked_at: '2026-10-05T09:30:00.000+06:30' };
    expect(primaryAssignment([revoked, manager])?.role.name_en).toBe('Manager');
  });

  it('the same instant is decided by the assignment id', () => {
    const a = assignmentOf(PICKED.manager, {
      id: '0199a3f2-0000-7000-800e-00000000000a',
      assigned_at: barber.assigned_at,
    });
    const b = assignmentOf(PICKED.barber, {
      id: '0199a3f2-0000-7000-800e-00000000000b',
      assigned_at: barber.assigned_at,
    });
    expect(primaryAssignment([b, a])?.id).toBe('0199a3f2-0000-7000-800e-00000000000a');
  });

  it('Scenario: no role — none', () => {
    expect(primaryAssignment([])).toBeNull();
  });
});
