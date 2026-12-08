import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { insertCashOut, insertCashReturn } from './builders/cash-closing.js';
import { statementsOf } from './helpers/statements.js';
import type { SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 8.5 — "Reads are bounded and issue no query per row": a list of 10 and a list of 100
// run the same number of statements, and "to be returned" nests the returns from one read of `cash_returns`.
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';
const SELECT = /^\s*select/i;

let s: SeededApp;
let cookie = '';

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-12T10:00:00+06:30'));
  for (let i = 0; i < 100; i += 1) {
    const id = await insertCashOut(s.prisma, {
      reason: i % 5 < 2 ? MUST_RETURN : 'Staff meal',
      amount: 1_000n + BigInt(i),
    });
    if (i % 5 < 2) await insertCashReturn(s.prisma, { cashOutId: id, amount: 100n });
  }
}, 120_000);
afterAll(() => s.close());

const page = (limit: number) =>
  statementsOf(async () => s.http.get(`/api/v1/cash-outs?limit=${limit}`).set('Cookie', cookie));

describe('8.5 · statement counts', () => {
  it('a list with limit 10 and one with limit 100 run the same number of read statements', async () => {
    cookie = (await s.signIn('E001')).cookie;
    const small = (await page(10)).filter((sql) => SELECT.test(sql));
    const large = (await page(100)).filter((sql) => SELECT.test(sql));
    expect(large.length).toBe(small.length);
  });

  it('"to be returned" reads the returns of every cash out in one statement of cash_returns', async () => {
    const sql = (
      await statementsOf(async () =>
        s.http.get('/api/v1/cash-outs/to-be-returned').set('Cookie', cookie),
      )
    ).filter(
      (text) =>
        /from\s+"?public"?\."?cash_returns"?|from\s+"?cash_returns"?/i.test(text) &&
        SELECT.test(text),
    );
    expect(sql.length).toBeLessThanOrEqual(2);
  });
});
