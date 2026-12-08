import { describe, expect, it } from 'vitest';

import { ErrorCode, FieldIssueCode } from './error-codes.js';

// Keep sorted; new entries go in their sorted place.
// `ErrorCode` is sorted by key so two changes that each add a code do not collide at the end of the
// object (a merge-conflict hotspot, 30/Nov/2026).
describe('ErrorCode', () => {
  it('has its keys in sorted order', () => {
    const keys = Object.keys(ErrorCode);
    expect(keys).toEqual([...keys].sort());
  });
});

// add-role-permission-matrix task 1.1: the two codes of P1.RL.02 / 05 / 06 (Part 1 §11b) that no earlier
// change declared; the codes `last_admin`, `already_exists`, `invalid_transition` and
// `company_scope_required` are kept, not declared twice.
describe('role codes', () => {
  it('declares role_in_use as an error code and permission_unknown as a field code', () => {
    expect(ErrorCode.ROLE_IN_USE).toBe('role_in_use');
    expect(FieldIssueCode.PERMISSION_UNKNOWN).toBe('permission_unknown');
  });

  it('keeps the four codes an earlier change declared', () => {
    expect([
      ErrorCode.LAST_ADMIN,
      ErrorCode.ALREADY_EXISTS,
      ErrorCode.INVALID_TRANSITION,
      ErrorCode.COMPANY_SCOPE_REQUIRED,
    ]).toStrictEqual([
      'last_admin',
      'already_exists',
      'invalid_transition',
      'company_scope_required',
    ]);
  });

  it('does not use a field code as an error code', () => {
    expect(Object.values(ErrorCode)).not.toContain('permission_unknown');
  });
});
