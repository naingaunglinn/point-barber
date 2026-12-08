import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type CalendarHttp, calendarHttp } from './helpers/calendar-feed.js';

// add-booking-calendar task 2.4 (tests first) — "Calendar feed items carry names, times and services, never a
// phone, an address or an amount" and "Calendar feed redacts the bookings of branches outside the caller's read
// scope" (P3.BKG.02 · P3-RULE-11 · F-BK-19 · API-DATA-05 · P1-RULE-05), member by member, on the calendar
// scenario rows, clock 11:05 AM on Monday 05/Oct/2026.
const { B1, B3 } = FIXTURE_IDS.branches;
const E = FIXTURE_IDS.employees;

let c: CalendarHttp;
beforeAll(async () => {
  c = await calendarHttp();
});
afterAll(() => c.s.close());

const day = `branch_id=${B3}&from=2026-10-05&to=2026-10-05`;

describe('add-booking-calendar · booking · Calendar feed items carry names, times and services', () => {
  it('Scenario: Ma Su’s 10:00 AM booking — 10:00 + 30 + 15 = 10:45, the services in both languages', async () => {
    const res = await c.feed('E002', day);
    expect(res.status).toBe(200);
    const item = res.body.items.find((row: { id: string }) => row.id === c.world.bookings.suKoAung);
    expect(item).toStrictEqual({
      id: c.world.bookings.suKoAung,
      branch_id: B3,
      booked_employee_id: E.E004,
      customer_name: 'Ma Su',
      starts_at: '2026-10-05T10:00:00+06:30',
      ends_at: '2026-10-05T10:45:00+06:30',
      block_starts_at: '2026-10-05T10:00:00+06:30',
      block_ends_at: '2026-10-05T10:45:00+06:30',
      status: 1,
      channel: 2,
      location_type: 1,
      services_label_mm: 'ဆံပင်ညှပ်, မုတ်ဆိတ်ရိတ်',
      services_label_en: 'Haircut, Shave',
      redacted: false,
    });
    expect(Object.keys(item)).toHaveLength(14);
  });

  it('Scenario: A home booking shows its block but not the address', async () => {
    const items = await c.items('E002', day);
    expect(items.find((item) => item.id === c.world.bookings.phyoKoAungHome)).toMatchObject({
      location_type: 2,
      channel: 1,
      starts_at: '2026-10-05T14:00:00+06:30',
      ends_at: '2026-10-05T14:30:00+06:30',
      block_starts_at: '2026-10-05T13:30:00+06:30',
      block_ends_at: '2026-10-05T15:00:00+06:30',
      services_label_en: 'Haircut',
    });
  });

  it('the body holds no phone, no address, no customer id and no amount member', async () => {
    for (const who of ['E002', 'E001'] as const) {
      const res = await c.feed(who, `${day}&include_cancelled=true`);
      const text = JSON.stringify(res.body);
      expect(text).not.toContain('+95977123456');
      expect(text).not.toContain('+95945001122');
      expect(text).not.toContain('Test Lane');
      expect(text).not.toContain('customer_id');
      expect(text).not.toMatch(/_amount/);
    }
  });

  it('a service without name_en gives its Myanmar name in English; one service is its name', async () => {
    await c.s.prisma.services.update({
      where: { id: FIXTURE_IDS.services.SHAVE },
      data: { name_en: null },
    });
    const items = await c.items('E002', day);
    const item = items.find((row) => row.id === c.world.bookings.suKoAung);
    expect(item).toMatchObject({ services_label_en: 'Haircut, မုတ်ဆိတ်ရိတ်' });
    const single = items.find((row) => row.id === c.world.bookings.phyoZin);
    expect(single).toMatchObject({
      services_label_en: 'မုတ်ဆိတ်ရိတ်',
      services_label_mm: 'မုတ်ဆိတ်ရိတ်',
    });
    await c.s.prisma.services.update({
      where: { id: FIXTURE_IDS.services.SHAVE },
      data: { name_en: 'Shave' },
    });
  });
});

describe('add-booking-calendar · booking · Calendar feed redacts the bookings of branches outside the read scope', () => {
  const redactedB1 = () => ({
    id: null,
    branch_id: B1,
    booked_employee_id: E.E001,
    customer_name: null,
    starts_at: null,
    ends_at: null,
    block_starts_at: '2026-10-05T10:00:00+06:30',
    block_ends_at: '2026-10-05T10:30:00+06:30',
    status: null,
    channel: null,
    location_type: null,
    services_label_mm: null,
    services_label_en: null,
    redacted: true,
  });

  it('Scenario: Ma Hnin sees only the busy time at Point 1.0; U Kyaw Zin gets it whole', async () => {
    const hnin = await c.feed('E002', day);
    expect(hnin.body.items.filter((row: { redacted: boolean }) => row.redacted)).toStrictEqual([
      redactedB1(),
    ]);
    const zin = await c.feed('E001', day);
    expect(
      zin.body.items.filter((row: { branch_id: string }) => row.branch_id === B1),
    ).toMatchObject([
      { id: c.world.bookings.suZinB1, customer_name: 'Ma Su', status: 3, redacted: false },
    ]);
  });

  it('Scenario: Ko Zaw looks at U Kyaw Zin’s day — B1 whole, B3 redacted', async () => {
    const items = await c.items('E003', `employee_id=${E.E001}&from=2026-10-05&to=2026-10-05`);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      id: c.world.bookings.suZinB1,
      customer_name: 'Ma Su',
      redacted: false,
    });
    expect(items[1]).toStrictEqual({
      id: null,
      branch_id: B3,
      booked_employee_id: E.E001,
      customer_name: null,
      starts_at: null,
      ends_at: null,
      block_starts_at: '2026-10-05T13:00:00+06:30',
      block_ends_at: '2026-10-05T13:15:00+06:30',
      status: null,
      channel: null,
      location_type: null,
      services_label_mm: null,
      services_label_en: null,
      redacted: true,
    });
  });
});
