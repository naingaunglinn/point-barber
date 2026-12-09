import { manageTokenSchema } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { newManageToken } from './manage-token';

// add-staff-booking task 7.6 — the token of one logical submit (ADR-004 · API-IDEM-03).
describe('add-staff-booking · newManageToken', () => {
  it('is 43 base64url characters the API accepts, and differs every time', () => {
    const tokens = Array.from({ length: 50 }, newManageToken);
    for (const token of tokens) expect(manageTokenSchema.safeParse(token).success).toBe(true);
    expect(new Set(tokens).size).toBe(50);
  });
});
