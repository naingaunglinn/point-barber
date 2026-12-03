import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ReceivableLedger, ReceivableLedgerRegistry } from '../src/modules/cash-closing/index.js';
import {
  FakeReceivableLedger,
  buildClosedDay,
  convertMustReturn,
  insertCashOut,
  insertCashReturn,
} from './builders/cash-closing.js';
import type { FixturePerson, SeededApp } from './helpers/seeded.js';
import { seededApp } from './helpers/seeded.js';

// add-cash-outs-returns task 5.7 — the `actions` flags of the presenter (spec "The `actions` flags tell the screen
// what the caller may do now"). Monday 05/Oct/2026 10:00 AM. Ma Hnin (E002) is Manager at B3, U Kyaw Zin (E001) Admin.
const { branches } = FIXTURE_IDS;
const NOW = '2026-10-05T10:00:00+06:30';
const MUST_RETURN = 'Temporary withdrawal — to be returned (owner / staff)';

let s: SeededApp;
const cookies = new Map<FixturePerson, string>();

beforeAll(async () => {
  s = await seededApp(new Date(NOW));
  // A staff advance's read asks the ledger for its receivable (as cash-out-reads.int.test.ts does).
  s.app
    .get(ReceivableLedgerRegistry)
    .use(new FakeReceivableLedger() as unknown as ReceivableLedger);
}, 60_000);
afterAll(() => s.close());

const actions = async (who: FixturePerson, id: string) => {
  const known = cookies.get(who) ?? (await s.signIn(who)).cookie;
  cookies.set(who, known);
  const res = await s.http.get(`/api/v1/cash-outs/${id}`).set('Cookie', known);
  expect(res.status).toBe(200);
  return res.body;
};

describe('5.7 · the actions of a cash out', () => {
  it('a Manager on an open-day expense: edit and cancel, no return', async () => {
    const id = await insertCashOut(s.prisma);
    expect((await actions('E002', id)).actions).toStrictEqual({
      can_edit: true,
      can_cancel: true,
      can_return: false,
    });
  });

  it('a staff advance: the Manager has neither flag, U Kyaw Zin (receivable.issue) both', async () => {
    const id = await insertCashOut(s.prisma, { reason: 'Salary advance', amount: 30_000n });
    expect((await actions('E002', id)).actions).toMatchObject({
      can_edit: false,
      can_cancel: false,
    });
    expect((await actions('E001', id)).actions).toMatchObject({ can_edit: true, can_cancel: true });
  });

  it('owed overnight cash with one active return: can_return, not can_cancel', async () => {
    const id = await insertCashOut(s.prisma, { reason: MUST_RETURN, amount: 60_000n });
    await insertCashReturn(s.prisma, { cashOutId: id });
    expect((await actions('E002', id)).actions).toStrictEqual({
      can_edit: true,
      can_cancel: false,
      can_return: true,
    });
  });

  it('a closed day and a converted cash out: no edit, no cancel; the closed day shows day_status 2', async () => {
    await buildClosedDay(s.prisma, branches.B3, '2026-10-02');
    const closed = await actions('E002', await insertCashOut(s.prisma, { date: '2026-10-02' }));
    expect(closed).toMatchObject({
      day_status: 2,
      actions: { can_edit: false, can_cancel: false },
    });
    const owed = await insertCashOut(s.prisma, { reason: MUST_RETURN, date: '2026-09-20' });
    await convertMustReturn(s.app, s.prisma, owed, 3_500n, '2026-09-30');
    expect((await actions('E002', owed)).actions).toMatchObject({
      can_edit: false,
      can_cancel: false,
    });
  });
});
