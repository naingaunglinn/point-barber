import { describe, expect, it } from 'vitest';

import { changesOf, redactImage, redactValue } from './audit-redaction.js';

// add-audit-log-screen task 2.5 — specs "Secrets are never shown" and "The detail shows the changed fields with label
// keys and the images" (P8-RULE-06 · design D5 · D6 · readings 3 and 7 · owner AL-C = A).
describe('redactValue', () => {
  it('masks the eight keys and any key ending _secret, at any depth and in lists', () => {
    const image = {
      token_hash: 'a',
      manage_token_hash: 'b',
      code_hash: 'c',
      google_sub: 'd',
      google_subject: 'e',
      token: 'f',
      id_token: 'g',
      authorization_code: 'h',
      client_secret: 'i',
      provider: { api_secret: 'j', keep: 'k', list: [{ token: 'l', keep: 'm' }] },
    };
    const masked = redactValue(image);
    expect(masked).toStrictEqual({
      token_hash: '•••',
      manage_token_hash: '•••',
      code_hash: '•••',
      google_sub: '•••',
      google_subject: '•••',
      token: '•••',
      id_token: '•••',
      authorization_code: '•••',
      client_secret: '•••',
      provider: { api_secret: '•••', keep: 'k', list: [{ token: '•••', keep: 'm' }] },
    });
  });

  it('masks no other key — a phone and an e-mail show as stored (owner AL-C = A)', () => {
    const image = { phone: '09 7700 0003', email: 'a@point.test', secret_note: 'kept', tokens: 3 };
    expect(redactValue(image)).toStrictEqual(image);
  });

  it('leaves scalars and null alone', () => {
    expect(redactValue(null)).toBeNull();
    expect(redactValue(7)).toBe(7);
    expect(redactImage(null)).toBeNull();
    expect(redactImage([1])).toBeNull();
  });
});

describe('changesOf', () => {
  it('lists the keys whose value differs, sorted by field, with the label key', () => {
    expect(
      changesOf(
        'branches',
        { phone: null, name: 'A', same: 1 },
        { phone: '09', name: 'B', same: 1 },
      ),
    ).toStrictEqual([
      { field: 'name', label_key: 'field.branches.name', before: 'A', after: 'B' },
      { field: 'phone', label_key: 'field.branches.phone', before: null, after: '09' },
    ]);
  });

  it('counts a key missing on one side as null, and equal nested values as equal whatever their key order', () => {
    expect(changesOf('sales', { a: 1 }, { a: 1, b: null })).toStrictEqual([]);
    expect(
      changesOf('sales', { x: { p: 1, q: [1, 2] } }, { x: { q: [1, 2], p: 1 } }),
    ).toStrictEqual([]);
    expect(changesOf('sales', { x: { p: 1 } }, { x: { p: 2 } })).toHaveLength(1);
    expect(changesOf('sales', { x: [1, 2] }, { x: [2, 1] })).toHaveLength(1);
  });

  it('an INSERT lists every non-null key, a DELETE too', () => {
    expect(changesOf('sale_items', null, { a: 1, b: null, c: 'x' })).toStrictEqual([
      { field: 'a', label_key: 'field.sale_items.a', before: null, after: 1 },
      { field: 'c', label_key: 'field.sale_items.c', before: null, after: 'x' },
    ]);
    expect(changesOf('sale_items', { a: 1, b: null }, null)).toStrictEqual([
      { field: 'a', label_key: 'field.sale_items.a', before: 1, after: null },
    ]);
  });

  it('a masked key reads the same on both sides and is never changed', () => {
    const before = redactImage({ manage_token_hash: 'old', note: 'a' });
    const after = redactImage({ manage_token_hash: 'new', note: 'b' });
    expect(changesOf('bookings', before, after).map((change) => change.field)).toStrictEqual([
      'note',
    ]);
  });
});
