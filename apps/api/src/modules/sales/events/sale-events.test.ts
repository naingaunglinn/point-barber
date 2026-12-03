import {
  firstMoneyMember,
  paymentVoided,
  saleCancelled,
  saleFinished,
  saleUpdated,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type WalkinParties, saleEvents, walkinRooms } from './sale-events.js';

// add-realtime-gateway task 5.2 — the pure builders of the Part 4 sale events (P4-RULE-21 · Part 4 §10 ·
// design D9): rooms without duplicates, ids and status only, never an amount.
const B3 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10';
const KO_AUNG = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a12';
const MA_HNIN = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a16';
const VISIT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13';
const SALE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14';
const PAYMENT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a17';

const own: WalkinParties = { branch_id: B3, performer_user_id: KO_AUNG, recorder_user_id: KO_AUNG };
const sale = { id: SALE, visit_id: VISIT };

describe('walkinRooms', () => {
  it('the performer and the recorder are one person: two rooms', () => {
    expect(walkinRooms(own)).toStrictEqual([`branch:${B3}`, `user:${KO_AUNG}`]);
  });

  it('a recorder who is another user: the branch, then both users in alphabetical order', () => {
    expect(
      walkinRooms({ branch_id: B3, performer_user_id: MA_HNIN, recorder_user_id: KO_AUNG }),
    ).toStrictEqual([`branch:${B3}`, `user:${KO_AUNG}`, `user:${MA_HNIN}`]);
  });

  it('a performer with no user and a sale with no visit keep the branch room', () => {
    expect(
      walkinRooms({ branch_id: B3, performer_user_id: null, recorder_user_id: null }),
    ).toStrictEqual([`branch:${B3}`]);
  });
});

describe('saleEvents', () => {
  it('sale.updated: ids and the change, no amount, matches the catalogue schema', () => {
    const event = saleEvents.updated(sale, 'lines', own, KO_AUNG);
    expect(event).toStrictEqual({
      name: 'sale.updated',
      payload: {
        sale_id: SALE,
        visit_id: VISIT,
        change: 'lines',
        branch_id: B3,
        actor_user_id: KO_AUNG,
      },
      rooms: [`branch:${B3}`, `user:${KO_AUNG}`],
    });
    expect(saleUpdated.payload.safeParse(event.payload).success).toBe(true);
    expect(firstMoneyMember(event.payload)).toBeUndefined();
  });

  it('a sale with no visit has no visit_id and only the branch room', () => {
    const none: WalkinParties = { branch_id: B3, performer_user_id: null, recorder_user_id: null };
    const event = saleEvents.updated({ id: SALE, visit_id: null }, 'payments', none, KO_AUNG);
    expect(event.payload).not.toHaveProperty('visit_id');
    expect(event.rooms).toStrictEqual([`branch:${B3}`]);
    expect(saleUpdated.payload.safeParse(event.payload).success).toBe(true);
  });

  it('sale.finished: the receipt number and the business date, finished_by_user_id = the caller', () => {
    const event = saleEvents.finished(
      { ...sale, receipt_number: 'B3-2026-OCT-00001', business_date: '2026-10-05' },
      own,
      KO_AUNG,
    );
    expect(event.payload).toStrictEqual({
      sale_id: SALE,
      visit_id: VISIT,
      receipt_number: 'B3-2026-OCT-00001',
      business_date: '2026-10-05',
      finished_by_user_id: KO_AUNG,
      branch_id: B3,
      actor_user_id: KO_AUNG,
    });
    expect(saleFinished.payload.safeParse(event.payload).success).toBe(true);
    expect(firstMoneyMember(event.payload)).toBeUndefined();
  });

  it('sale.cancelled: the sale and its visit', () => {
    const event = saleEvents.cancelled(sale, own, KO_AUNG);
    expect(saleCancelled.payload.safeParse(event.payload).success).toBe(true);
    expect(event.rooms).toStrictEqual([`branch:${B3}`, `user:${KO_AUNG}`]);
  });

  it('payment.voided: the branch and the performer — never the recorder', () => {
    const event = saleEvents.paymentVoided(
      { id: PAYMENT },
      { id: SALE },
      { branch_id: B3, performer_user_id: MA_HNIN, recorder_user_id: KO_AUNG },
      KO_AUNG,
    );
    expect(event).toStrictEqual({
      name: 'payment.voided',
      payload: { payment_id: PAYMENT, sale_id: SALE, branch_id: B3, actor_user_id: KO_AUNG },
      rooms: [`branch:${B3}`, `user:${MA_HNIN}`],
    });
    expect(paymentVoided.payload.safeParse(event.payload).success).toBe(true);
  });
});
