import { describe, expect, it } from 'vitest';

import { linkPath } from './audit-links.js';

// add-audit-log-screen task 2.6 — design D7 · owner AL7 ★: the record's screen, only for an entity type with a page.
describe('linkPath', () => {
  it('links the branch, the company, the sale and the sale of its lines', () => {
    expect(linkPath('branches', 'b1', {})).toBe('/settings/branches/b1');
    expect(linkPath('companies', 'c1', {})).toBe('/settings/company');
    expect(linkPath('sales', 's1', {})).toBe('/sales/s1');
    expect(linkPath('sale_items', 'i1', { sale_id: 's2' })).toBe('/sales/s2');
    expect(linkPath('payments', 'p1', { sale_id: 's3' })).toBe('/sales/s3');
  });

  it('answers null without an id, without the sale of the image, and for any other type', () => {
    expect(linkPath('branches', null, {})).toBeNull();
    expect(linkPath('sale_items', 'i1', {})).toBeNull();
    expect(linkPath('payments', 'p1', { sale_id: null })).toBeNull();
    expect(linkPath('customers', 'c1', {})).toBeNull();
    expect(linkPath('constructor', 'x', {})).toBeNull();
  });
});
