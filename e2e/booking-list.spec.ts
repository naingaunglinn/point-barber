import { randomUUID } from 'node:crypto';

import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-booking-list tasks 6.1 and 6.2 (part B3) — the Bookings list end to end on the stack (AD-BKG-08 · AD-LIST-01 /
// 02 / 03 / 05 · AD-NAV-02 · AD-STATE-04 · AD-QA-01 · owners BL2 – BL4 · CG-TEST-06). Ma Hnin (1280 × 800, MM and EN)
// opens Calendar › Bookings list, sees the five B3 rows of spec-fixtures §10.6 and the page total 50,000, presses
// Online and Home (row (2) only), clears them, searches `7712 3456` (Ma Su's two rows), opens Ma Su's booking in the
// drawer and goes Back to the same filters; axe on the screen. Ko Aung (360 × 800) opens the list from More and sees
// the cards under two date headings; a barber whose role is taken off for the test (Ko Min) gets the 403 page. The
// real clock runs, so the five rows (a test builder, never seeded — design "Scenario rows") sit on tomorrow and the
// day after at B3, with their own customers, and are removed again; Ko Min's role is put back. Elements by test id
// or role, never by text. Code requests in this file: 3 (Ma Hnin, Ko Aung, Ko Min), verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const MA_SU_PHONE = '7712 3456';
const MA_SU_E164 = '+95977123456';

interface Row {
  readonly id: string;
  /** Days from today (Myanmar calendar) and the start, `HH:MM`, and the minutes. */
  readonly day: 1 | 2;
  readonly start: string;
  readonly minutes: number;
  readonly employee: 'E004' | 'E005';
  readonly customer: 'su' | 'other';
  readonly name: string;
  readonly home: boolean;
  readonly online: boolean;
  readonly cancelled: boolean;
  /** Services and their prices (Haircut / Shave / Hair wash) and the transport fee: the total of §10.6. */
  readonly items: readonly (readonly [string, number])[];
  readonly fee: number | null;
}

// (1) 13,000 · (4) 3,000 · (2) 14,000 (Home, Online) · (5) 10,000 (Cancelled) · (6) 10,000 — the sum is 50,000.
const ROWS: readonly Row[] = [
  row({
    day: 1,
    start: '10:00',
    minutes: 45,
    employee: 'E004',
    customer: 'su',
    name: 'Ma Su',
    items: [
      ['Haircut', 10_000],
      ['Shave', 3_000],
    ],
  }),
  row({
    day: 1,
    start: '11:30',
    minutes: 30,
    employee: 'E005',
    customer: 'other',
    name: 'Ko Phyo',
    items: [['Shave', 3_000]],
  }),
  row({
    day: 1,
    start: '14:00',
    minutes: 45,
    employee: 'E004',
    customer: 'other',
    name: 'Ma Thida',
    home: true,
    online: true,
    items: [['Haircut', 8_000]],
    fee: 6_000,
  }),
  row({
    day: 1,
    start: '16:00',
    minutes: 45,
    employee: 'E004',
    customer: 'other',
    name: 'Daw Khin',
    cancelled: true,
    items: [
      ['Haircut', 8_000],
      ['Hair wash', 2_000],
    ],
  }),
  row({
    day: 2,
    start: '10:00',
    minutes: 45,
    employee: 'E004',
    customer: 'su',
    name: 'Mg Mg',
    items: [['Haircut', 10_000]],
  }),
];

function row(
  change: Partial<Row> &
    Pick<Row, 'day' | 'start' | 'minutes' | 'employee' | 'customer' | 'name' | 'items'>,
): Row {
  return { id: randomUUID(), home: false, online: false, cancelled: false, fee: null, ...change };
}

let hnin: Session;
let aung: Session;
let min: Session;
let otherCustomer: string;
let minRoles: string[] = [];
const days: Record<1 | 2, { iso: string; heading: string }> = {
  1: { iso: '', heading: '' },
  2: { iso: '', heading: '' },
};

/** The Myanmar calendar day `offset` days from today, as `2026-10-06` and as the heading `Tue, 06/Oct/2026`. */
function dayOf(offset: number): { iso: string; heading: string } {
  const text = sql(
    `SELECT to_char((now() AT TIME ZONE 'Asia/Yangon')::date + ${offset}, 'YYYY-MM-DD') || '|' ||
            to_char((now() AT TIME ZONE 'Asia/Yangon')::date + ${offset}, 'Dy, DD/Mon/YYYY');`,
  ).trim();
  const [iso = '', heading = ''] = text.split('|');
  return { iso, heading };
}

/** One booking of B3 with its items; the customer is Ma Su or the spec's own. Home needs an address and a fee. */
function insertRow(item: Row): void {
  const customer =
    item.customer === 'su'
      ? `(SELECT id FROM customers WHERE phone_normalized = '${MA_SU_E164}')`
      : `'${otherCustomer}'`;
  const at = `(((now() AT TIME ZONE 'Asia/Yangon')::date + ${item.day} + time '${item.start}') AT TIME ZONE 'Asia/Yangon')`;
  const channelUser = item.online
    ? 'NULL'
    : `(SELECT id FROM users WHERE email = '${PEOPLE.hnin}')`;
  const home = item.home ? `2, 'e2e list address', ${item.fee ?? 0}` : '1, NULL, NULL';
  const cancel = item.cancelled
    ? `0, now(), (SELECT id FROM booking_cancel_reasons ORDER BY id LIMIT 1), 1`
    : '1, NULL, NULL, NULL';
  sql(
    `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, location_type, home_address,
       transport_fee_amount, channel, created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at,
       business_date, status, cancelled_at, cancel_reason_id, cancelled_by_actor, manage_token_hash)
     SELECT '${item.id}', b.id, ${customer}, '${item.name}', e.id, ${home}, ${item.online ? 1 : 2}, ${channelUser},
       ${at}, ${at} + interval '${item.minutes} minutes', ${at}, ${at} + interval '${item.minutes} minutes',
       (${at} AT TIME ZONE 'Asia/Yangon')::date, ${cancel}, 'e2e-booking-list-${item.id}'
     FROM branches b, employees e WHERE b.code = 'B3' AND e.employee_code = '${item.employee}';`,
  );
  item.items.forEach(([service, price], index) => {
    sql(
      `INSERT INTO booking_items (id, booking_id, sort_order, service_id, unit_price_amount, duration_minutes)
       SELECT '${randomUUID()}', '${item.id}', ${index + 1}, s.id, ${price}, 15 FROM services s WHERE s.name_en = '${service}';`,
    );
  });
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  days[1] = dayOf(1);
  days[2] = dayOf(2);
  otherCustomer = randomUUID();
  sql(
    `INSERT INTO customers (id, company_id, name, phone, phone_normalized, status)
     SELECT '${otherCustomer}', c.company_id, 'E2E list guest', '09 4000 1111', '+95940001111', 1
     FROM customers c WHERE c.phone_normalized = '${MA_SU_E164}';
     UPDATE customers SET status = 1, archived_at = NULL WHERE phone_normalized = '${MA_SU_E164}';`,
  );
  for (const item of ROWS) insertRow(item);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  // Ko Min's Barber role is taken off for the 403 case and put back in afterAll; his session starts without it.
  minRoles = sql(
    `SELECT er.id FROM employee_roles er JOIN employees e ON e.id = er.employee_id
     WHERE e.employee_code = 'E005' AND er.revoked_at IS NULL;`,
  )
    .trim()
    .split('\n')
    .filter((id) => id !== '');
  sql(`UPDATE employee_roles SET revoked_at = now() WHERE id IN ('${minRoles.join("', '")}');`);
  min = await sessionOf(playwright, PEOPLE.min);
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(() => {
  if (minRoles.length > 0) {
    sql(`UPDATE employee_roles SET revoked_at = NULL WHERE id IN ('${minRoles.join("', '")}');`);
  }
  const ids = ROWS.map((item) => item.id).join("', '");
  // hard-delete: CG-TEST-09 — e2e set-up: the items this spec wrote for itself; nothing else points at them
  sql(`DELETE FROM booking_items WHERE booking_id IN ('${ids}');`);
  // hard-delete: CG-TEST-09 — e2e set-up: the bookings this spec wrote for itself; nothing else points at them
  sql(`DELETE FROM bookings WHERE id IN ('${ids}');`);
  // hard-delete: CG-TEST-09 — e2e set-up: the customer this spec wrote for itself, after its bookings
  sql(`DELETE FROM customers WHERE id = '${otherCustomer}';`);
});

const rowsOf = (page: Page) => page.locator('[data-testid^="booking-row-"]');
const cell = (page: Page, item: Row) => page.getByTestId(`booking-row-${item.id}`);

async function listViolations(page: Page): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_21_AA)
    .include('[data-testid="booking-list"]')
    .analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

test.describe('6.1 Ma Hnin at 1280 × 800 — the five B3 rows, Online + Home, the search and the drawer', () => {
  for (const language of ['my', 'en'] as const) {
    test(language.toUpperCase(), async ({ browser }) => {
      setLanguage(PEOPLE.hnin, language);
      const { context, page } = await pageAs(browser, hnin, DESKTOP);
      try {
        await page.goto('/today');
        // Calendar › Bookings list from the rail.
        await page.getByTestId('nav-calendar').click();
        await expect(page).toHaveURL(/\/bookings\/list/);
        await expect(page.getByTestId('booking-list')).toBeVisible();

        // The five rows of §10.6 and the total of the page: 13,000 + 3,000 + 14,000 + 10,000 + 10,000.
        for (const item of ROWS) await expect(cell(page, item)).toBeVisible();
        await expect(rowsOf(page)).toHaveCount(ROWS.length);
        await expect(page.locator('[data-slot="totals"]')).toContainText('50,000');
        expect(await listViolations(page)).toStrictEqual([]);

        // Online and Home: row (2) only, and both choices are in the address.
        const [, , home] = ROWS;
        if (home === undefined) throw new Error('the Home row is missing');
        await page.getByTestId('booking-list-channel').getByRole('button').first().click();
        await page.getByTestId('booking-list-home').click();
        await expect(rowsOf(page)).toHaveCount(1);
        await expect(cell(page, home)).toBeVisible();
        await expect(page).toHaveURL(/channel=1/);
        await expect(page).toHaveURL(/home=1/);

        // Cleared: the five rows again.
        await page.getByTestId('booking-list-channel').getByRole('button').first().click();
        await page.getByTestId('booking-list-home').click();
        await expect(rowsOf(page)).toHaveCount(ROWS.length);

        // `7712 3456` finds Ma Su's two rows; the first opens in the drawer and Back closes it, filters kept.
        await page.getByRole('searchbox').fill(MA_SU_PHONE);
        await expect(rowsOf(page)).toHaveCount(2);
        const [ma] = ROWS;
        if (ma === undefined) throw new Error('Ma Su row is missing');
        await cell(page, ma).click();
        await expect(page).toHaveURL(new RegExp(`drawer=booking(:|%3A)${ma.id}`));
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.goBack();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page).not.toHaveURL(/drawer=/);
        await expect(page).toHaveURL(/q=7712/);
        await expect(rowsOf(page)).toHaveCount(2);
      } finally {
        await context.close();
      }
    });
  }
});

test.describe('6.2 Ko Aung at 360 × 800 — the cards from More, and a role without a booking code', () => {
  test('Ko Aung opens the list from More and sees the cards under the two date headings', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.aung, 'en');
    const { context, page } = await pageAs(browser, aung, MOBILE);
    try {
      await page.goto('/more');
      await page.getByTestId('more-calendar-bookings-list').click();
      await expect(page).toHaveURL(/\/bookings\/list/);
      await expect(page.getByTestId('booking-list')).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
      const first = page.getByTestId(`booking-list-${days[1].iso}`);
      const second = page.getByTestId(`booking-list-${days[2].iso}`);
      await expect(first.getByRole('heading', { level: 2 })).toHaveText(days[1].heading);
      await expect(second.getByRole('heading', { level: 2 })).toHaveText(days[2].heading);
      await expect(first.getByRole('listitem')).toHaveCount(4);
      await expect(second.getByRole('listitem')).toHaveCount(1);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBeLessThanOrEqual(0);
    } finally {
      await context.close();
    }
  });

  test('a barber without a booking code has no entry in More and gets the 403 page', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.min, 'en');
    const { context, page } = await pageAs(browser, min, MOBILE);
    try {
      await page.goto('/more');
      await expect(page.getByTestId('more')).toBeVisible();
      await expect(page.getByTestId('more-calendar')).toHaveCount(0);
      await page.goto('/bookings/list');
      await expect(page.getByTestId('refused-page')).toBeVisible();
      await expect(page.getByTestId('booking-list')).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});
