import {
  firstMoneyMember,
  visitCompleted,
  visitFinished,
  visitIncomplete,
  visitStarted,
} from '@point/shared';
import { describe, expect, it } from 'vitest';

import type { WalkinParties } from '../../sales/index.js';
import { visitEvents } from './visit-events.js';

// add-realtime-gateway task 5.2 — the pure builders of the Part 4 visit events (P4.VIS.03 / 05 / 06,
// P4.SAL.10 · design D9): two rooms for an own START, ids and status only.
const B3 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a10';
const KO_AUNG = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a12';
const E004 = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a15';
const VISIT = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a13';
const SALE = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a14';

const parties: WalkinParties = {
  branch_id: B3,
  performer_user_id: KO_AUNG,
  recorder_user_id: KO_AUNG,
};
const rooms = [`branch:${B3}`, `user:${KO_AUNG}`];

describe('visitEvents', () => {
  it('visit.started: own START, proxy_reason null, started_at in Myanmar time, two rooms', () => {
    const event = visitEvents.started(
      {
        id: VISIT,
        branch_id: B3,
        booking_id: null,
        performed_by_employee_id: E004,
        proxy_reason: null,
        started_at: new Date('2026-10-05T03:35:00Z'),
        is_late_entry: false,
      },
      SALE,
      parties,
      KO_AUNG,
    );
    expect(event).toStrictEqual({
      name: 'visit.started',
      payload: {
        visit_id: VISIT,
        sale_id: SALE,
        performed_by_employee_id: E004,
        started_at: '2026-10-05T10:05:00+06:30',
        is_late_entry: false,
        proxy_reason: null,
        branch_id: B3,
        actor_user_id: KO_AUNG,
      },
      rooms,
    });
    expect(visitStarted.payload.safeParse(event.payload).success).toBe(true);
    expect(firstMoneyMember(event.payload)).toBeUndefined();
  });

  it('visit.started: a booking id is carried when the visit came from a booking', () => {
    const booking = '0190a1b2-c3d4-7e5f-8a6b-7c8d9e0f1a18';
    const event = visitEvents.started(
      {
        id: VISIT,
        branch_id: B3,
        booking_id: booking,
        performed_by_employee_id: E004,
        proxy_reason: 1,
        started_at: new Date('2026-10-05T03:35:00Z'),
        is_late_entry: false,
      },
      SALE,
      parties,
      KO_AUNG,
    );
    expect(event.payload).toMatchObject({ booking_id: booking, proxy_reason: 1 });
    expect(visitStarted.payload.safeParse(event.payload).success).toBe(true);
  });

  it.each([
    ['completed', visitCompleted, 2],
    ['incomplete', visitIncomplete, 0],
    ['finished', visitFinished, 3],
  ] as const)('visit.%s carries status %i', (name, entry, status) => {
    const event = visitEvents[name]({ id: VISIT }, SALE, parties, KO_AUNG);
    expect(event.name).toBe(`visit.${name}`);
    expect(event.payload).toStrictEqual({
      visit_id: VISIT,
      sale_id: SALE,
      status,
      branch_id: B3,
      actor_user_id: KO_AUNG,
    });
    expect(event.rooms).toStrictEqual(rooms);
    expect(entry.payload.safeParse(event.payload).success).toBe(true);
  });
});
