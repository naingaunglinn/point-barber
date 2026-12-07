import { describe, expect, it } from 'vitest';

import { branchCodeOf } from './branch-code';

describe('branchCodeOf', () => {
  it('upper-cases a code, ignoring spaces around it', () => {
    expect(branchCodeOf('b3')).toBe('B3');
    expect(branchCodeOf(' B3 ')).toBe('B3');
    expect(branchCodeOf('ab12')).toBe('AB12');
  });

  it('is null for nothing and for text that cannot be a code', () => {
    expect(branchCodeOf(undefined)).toBeNull();
    expect(branchCodeOf(null)).toBeNull();
    expect(branchCodeOf('')).toBeNull();
    expect(branchCodeOf('B-3')).toBeNull();
    expect(branchCodeOf('B3/../x')).toBeNull();
    expect(branchCodeOf('ABCDEFGHIJK')).toBeNull();
  });
});
