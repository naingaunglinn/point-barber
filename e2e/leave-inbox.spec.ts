import { randomInt, randomUUID } from 'node:crypto';

import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-leave-requests tasks 7.1 and 7.2 (spec "Pending leaves appear in the approvals inbox" · "My leave and the
// request form" · "The leave drawer shows the affected bookings and the actions the user may take" · P2.LV.03 ·
// P2.LV.07 · P2.LV.08 · D-BKG-19 · AD-LV-01 · AD-LV-02 · AD-NTF-04 · CG-TEST-06). Elements by test id. The real
// clock runs, so every leave is on a day picked at random within the next two years (never twice the same day for
// one person across runs); the two bookings of 7.1 are inserted by SQL for that day and removed at the end. The
// staff bell is not wired in this branch, so the `leave.requested` notification is read from `GET /v1/notifications`,
// the list the bell shows, and its link is opened. Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_AUNG = '0199a3f2-0000-7000-8003-00000000e004';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';

let aung: Session;
let hnin: Session;
let admin: Session;
let aungApi: APIRequestContext;
let hninApi: APIRequestContext;
let paidType: string;
let sickType: string;

const types = z.object({
  items: z.array(z.object({ id: z.string(), name_en: z.string().nullable() })),
});
const leaveBody = z.object({
  id: z.string(),
  status: z.number(),
  decision_note: z.string().nullable().optional(),
});
const notificationsBody = z.object({
  items: z.array(z.object({ id: z.string(), link_path: z.string().nullable() })),
});

/** A day 60 – 760 days ahead (UTC calendar; far enough from today that the 7-day look-back never matters). */
function randomDay(): string {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + 60 + randomInt(700));
  return utcDateOf(day);
}

/** `2027-03-04` → `04/03/2027`, the way a person types it into the date field. */
const typed = (day: string) => day.split('-').reverse().join('/');

async function requestVia(
  api: APIRequestContext,
  data: { leave_type_id: string; start_date: string; employee_id?: string },
): Promise<string> {
  const res = await api.post('/api/v1/leaves', {
    headers: APP_HEADERS,
    data: { ...data, end_date: data.start_date, day_portion: 1 },
  });
  expect(res.status()).toBe(201);
  return (await readJson(leaveBody, res)).id;
}

async function statusOf(api: APIRequestContext, id: string): Promise<z.output<typeof leaveBody>> {
  return readJson(leaveBody, await api.get(`/api/v1/leaves/${id}`));
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code requests (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  admin = await sessionOf(playwright, KYAW_ZIN);
  aungApi = await apiAs(playwright, aung);
  hninApi = await apiAs(playwright, hnin);
  const list = await readJson(types, await aungApi.get('/api/v1/leave-types?status=1'));
  const named = (name: string): string => {
    const found = list.items.find((item) => item.name_en === name);
    if (found === undefined) throw new Error(`The fixture leave type ${name} is missing`);
    return found.id;
  };
  paidType = named('Paid leave');
  sickType = named('Sick leave');
  for (const email of [PEOPLE.aung, PEOPLE.hnin, KYAW_ZIN]) setLanguage(email, 'en');
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(async () => {
  await aungApi.dispose();
  await hninApi.dispose();
});

/** A test-builder booking of Ko Aung at Point 3.0 on `day`, `start` – `end` (Myanmar time). */
function insertBooking(day: string, start: string, end: string): string {
  const id = randomUUID();
  sql(
    `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
       created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at, business_date, status,
       manage_token_hash)
     VALUES ('${id}', '${B3}', (SELECT id FROM customers ORDER BY id LIMIT 1), 'Leave e2e',
       '${KO_AUNG}', 2, (SELECT id FROM users WHERE email = '${PEOPLE.hnin}'),
       '${day}T${start}:00+06:30', '${day}T${end}:00+06:30', '${day}T${start}:00+06:30',
       '${day}T${end}:00+06:30', '${day}', 1, 'e2e-leave-${id}');`,
  );
  return id;
}

async function requestFromTheForm(page: Page, day: string): Promise<string> {
  await page.goto('/me/leave');
  await page.getByTestId('leave-request').click();
  await expect(page.getByTestId('leave-form')).toBeVisible();
  await page.getByTestId(`leave-type-${paidType}`).click();
  const start = page.getByTestId('leave-field-start_date').getByRole('textbox');
  await start.fill(typed(day));
  await start.blur();
  const posted = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/v1/leaves' &&
      response.request().method() === 'POST',
  );
  await page.getByTestId('leave-submit').click();
  const response = await posted;
  expect(response.status()).toBe(201);
  return (await readJson(leaveBody, response)).id;
}

for (const [name, viewport] of [
  ['360 × 800', MOBILE],
  ['1280 × 800', DESKTOP],
] as const) {
  test(`7.1 at ${name} — Ko Aung requests Paid leave; Ma Hnin gets the notification, sees both bookings and approves; the bookings stay BOOKED`, async ({
    browser,
  }) => {
    const day = randomDay();
    const bookings = [insertBooking(day, '10:00', '10:30'), insertBooking(day, '14:00', '14:30')];
    try {
      const phone = await pageAs(browser, aung, viewport);
      const id = await requestFromTheForm(phone.page, day);
      await expect(phone.page.getByTestId(`leave-row-${id}`)).toBeVisible();

      // Ma Hnin's notification `leave.requested`: its link is the leave.
      await expect
        .poll(async () => {
          const list = await readJson(
            notificationsBody,
            await hninApi.get('/api/v1/notifications'),
          );
          return list.items.filter((item) => item.link_path === `/leave/${id}`).length;
        })
        .toBe(1);
      const manager = await pageAs(browser, hnin, viewport);
      await manager.page.goto(`/leave/${id}`);
      await expect(manager.page.getByTestId('leave-drawer')).toBeVisible();
      for (const booking of bookings) {
        await expect(manager.page.getByTestId(`leave-affected-${booking}`)).toBeVisible();
      }
      const decided = manager.page.waitForResponse(
        (response) =>
          response.url().endsWith(`/api/v1/leaves/${id}/approve`) &&
          response.request().method() === 'POST',
      );
      await manager.page.getByTestId('leave-approve').click();
      expect((await decided).status()).toBe(200);
      expect((await statusOf(hninApi, id)).status).toBe(2);

      // Ko Aung's My leave shows Approved.
      await phone.page.reload();
      await expect(phone.page.getByTestId(`leave-row-${id}`)).toBeVisible();
      await expect(phone.page.locator('body')).toContainText('Approved');
      expect((await statusOf(aungApi, id)).status).toBe(2);

      // The approval does not touch the bookings: both are still BOOKED (1).
      expect(
        sql(`SELECT status FROM bookings WHERE id IN ('${bookings.join("', '")}') ORDER BY id;`)
          .trim()
          .split('\n'),
      ).toStrictEqual(['1', '1']);
      await manager.context.close();
      await phone.context.close();
    } finally {
      // hard-delete: CG-TEST-09 — the two bookings this test inserted above, no other writer in this spec
      sql(`DELETE FROM bookings WHERE id IN ('${bookings.join("', '")}');`);
    }
  });
}

test.describe('7.2 the approvals inbox at 1280 × 800', () => {
  test('Ma Hnin finds no Approve on her own leave; U Kyaw Zin approves it from the approvals inbox', async ({
    browser,
  }) => {
    const id = await requestVia(hninApi, { leave_type_id: paidType, start_date: randomDay() });
    const own = await pageAs(browser, hnin, DESKTOP);
    await own.page.goto(`/team/leave?drawer=leave:${id}`);
    await expect(own.page.getByTestId('leave-drawer')).toBeVisible();
    await expect(own.page.getByTestId('leave-approve')).toHaveCount(0);
    await expect(own.page.getByTestId('leave-reject')).toHaveCount(0);
    // Her own leave is not in her inbox either.
    await own.page.goto('/approvals');
    await expect(own.page.getByTestId('inbox-tab-leave')).toBeVisible();
    await expect(own.page.getByTestId(`inbox-leave-${id}`)).toHaveCount(0);
    await own.context.close();

    const boss = await pageAs(browser, admin, DESKTOP);
    await boss.page.goto('/approvals');
    await expect(boss.page.getByTestId('inbox-tab-leave')).toBeVisible();
    const card = boss.page.getByTestId(`inbox-leave-${id}`);
    await expect(card).toBeVisible();
    const decided = boss.page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/leaves/${id}/approve`) &&
        response.request().method() === 'POST',
    );
    await card.getByRole('button', { name: 'Approve' }).click();
    expect((await decided).status()).toBe(200);
    await expect(card).toHaveCount(0);
    expect((await statusOf(hninApi, id)).status).toBe(2);
    await boss.context.close();
  });

  test('Ma Hnin requests Sick leave for Ko Min, then rejects a second request with a note from the inbox', async ({
    browser,
  }) => {
    const first = await requestVia(hninApi, {
      leave_type_id: sickType,
      start_date: randomDay(),
      employee_id: KO_MIN,
    });
    const second = await requestVia(hninApi, {
      leave_type_id: sickType,
      start_date: randomDay(),
      employee_id: KO_MIN,
    });
    expect((await statusOf(hninApi, first)).status).toBe(1);
    const manager = await pageAs(browser, hnin, DESKTOP);
    await manager.page.goto('/approvals');
    const card = manager.page.getByTestId(`inbox-leave-${second}`);
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Reject' }).click();
    await card.getByRole('textbox').fill('Short staffed that day');
    const decided = manager.page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/v1/leaves/${second}/reject`) &&
        response.request().method() === 'POST',
    );
    await card.getByRole('button', { name: 'Reject' }).last().click();
    expect((await decided).status()).toBe(200);
    await expect(card).toHaveCount(0);
    const stored = await statusOf(hninApi, second);
    expect(stored.status).toBe(3);
    expect(stored.decision_note).toBe('Short staffed that day');
    // The first request is untouched and still waits.
    await expect(manager.page.getByTestId(`inbox-leave-${first}`)).toBeVisible();
    await manager.context.close();
  });
});
