import { describe, expect, it } from 'vitest';

import { withoutSecrets } from './secrets.js';

// add-attendance-clock task 2.4 — spec "An attendance QR token never reaches a log, a trace or an audit
// row" (P5-RULE-17 · API-AUD-01 · CG-SEC-10): the deny-list drops `token` and `qr_token` at any depth.
describe('withoutSecrets · the branch QR token', () => {
  const TOKEN = 'k3J9xQw2LmN8pRt5VbYc7ZaD1fGhE4sUoI6yXnTq0Ae';

  it('drops qr_token and token at the top level', () => {
    expect(withoutSecrets({ id: 'r1', qr_token: TOKEN, token: TOKEN })).toStrictEqual({ id: 'r1' });
  });

  it('drops them in nested objects and in lists, at any depth', () => {
    const cleaned = withoutSecrets({
      after: { id: 'r1', branch_id: 'b3', qr_token: TOKEN },
      history: [
        { id: 'a', token: TOKEN },
        { id: 'b', nested: { deep: { qr_token: TOKEN } } },
      ],
    });
    expect(cleaned).toStrictEqual({
      after: { id: 'r1', branch_id: 'b3' },
      history: [{ id: 'a' }, { id: 'b', nested: { deep: {} } }],
    });
    expect(JSON.stringify(cleaned)).not.toContain(TOKEN);
  });

  it('keeps a member that only contains the word token', () => {
    expect(withoutSecrets({ qr_token_id: 'x', tokens_count: 2 })).toStrictEqual({
      qr_token_id: 'x',
      tokens_count: 2,
    });
  });
});
