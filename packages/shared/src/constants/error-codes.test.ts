import { describe, expect, it } from 'vitest';

import { ErrorCode } from './error-codes.js';

// Keep sorted; new entries go in their sorted place.
// `ErrorCode` is sorted by key so two changes that each add a code do not collide at the end of the
// object (a merge-conflict hotspot, 30/Nov/2026).
describe('ErrorCode', () => {
  it('has its keys in sorted order', () => {
    const keys = Object.keys(ErrorCode);
    expect(keys).toEqual([...keys].sort());
  });
});
