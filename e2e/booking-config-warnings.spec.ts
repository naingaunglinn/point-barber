import { AxeBuilder } from '@axe-core/playwright';
import { randomInt, randomUUID } from 'node:crypto';

import { expect, test } from './fixtures.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  DESKTOP,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-booking-config-warnings task 6.1 — the booking warnings of the catalogue and eligibility screens end to end on
// the stack (spec "The screen that saved lists the booking warnings under its form" · D-BKG-19 · AD-QA-03 · CG-TEST-06).
// Elements by test id; the texts checked are the English ones the spec names. The real clock runs, so each booking
// is a test-builder row of Ko Min at Point 3.0 on a day 60 – 760 days ahead (the warnings list every BOOKED booking
// from today on), inserted by SQL and removed at the end; Shave is switched on again and Ko Min's Haircut rows are put
// back. Code requests in this file: 2 (U Kyaw Zin, Ma Hnin), verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const HNIN = 'hnin@point.test';
const B3 = '0199a3f2-0000-7000-8001-0000000000b3';
const KO_MIN = '0199a3f2-0000-7000-8003-00000000e005';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const SERVICE = (name: string) => `(SELECT id FROM services WHERE name_en = '${name}')`;

let admin: Session;
let hnin: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  setLanguage(KYAW_ZIN, 'en');
  setLanguage(HNIN, 'en');
  admin = await sessionOf(playwright, KYAW_ZIN);
  hnin = await sessionOf(playwright, HNIN);
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});

/** A day 60 – 760 days ahead (UTC calendar), far from every other spec's bookings. */
function randomDay(): string {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + 60 + randomInt(700));
  return utcDateOf(day);
}

/** Ko Min's booking at Point 3.0 on `day`, 4:00 – 4:45 PM, with the services named (price, minutes) — BOOKED. */
function insertBooking(day: string, items: readonly [string, number, number][]): string {
  const id = randomUUID();
  sql(
    `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
       created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at, business_date, status,
       manage_token_hash)
     VALUES ('${id}', '${B3}', (SELECT id FROM customers ORDER BY id LIMIT 1), 'Warnings e2e',
       '${KO_MIN}', 2, (SELECT id FROM users WHERE email = '${HNIN}'),
       '${day}T16:00:00+06:30', '${day}T16:45:00+06:30', '${day}T16:00:00+06:30',
       '${day}T16:45:00+06:30', '${day}', 1, 'e2e-warnings-${id}');` +
      items
        .map(
          ([name, price, minutes], index) =>
            `INSERT INTO booking_items (id, booking_id, sort_order, service_id, unit_price_amount, duration_minutes)
             VALUES ('${randomUUID()}', '${id}', ${index + 1}, ${SERVICE(name)}, ${price}, ${minutes});`,
        )
        .join(''),
  );
  return id;
}

function removeBooking(id: string): void {
  sql(
    `DELETE FROM booking_items WHERE booking_id = '${id}';` + // hard-delete: CG-TEST-09 — test set-up: the booking this file inserted
      `DELETE FROM bookings WHERE id = '${id}';`, // hard-delete: CG-TEST-09 — test set-up: the booking this file inserted
  );
}

test.describe('add-booking-config-warnings · the booking warnings on the screens', () => {
  test('6.1 — U Kyaw Zin switches Shave off with Ko Phyo’s booking in the future: the alert lists it, Open booking opens it, it is still BOOKED with 11,000', async ({
    browser,
  }) => {
    const booking = insertBooking(randomDay(), [
      ['Haircut', 8000, 30],
      ['Shave', 3000, 15],
    ]);
    const shave = sql(`SELECT id FROM services WHERE name_en = 'Shave';`).trim();
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    try {
      await page.goto(`/settings/services/${shave}/details`);
      await expect(page.getByTestId('service-details-form')).toBeVisible();
      await page.getByTestId('service-status-inactive').click();
      await page.getByTestId('service-save').click();

      const alert = page.getByTestId('booking-warning-service_inactive_with_bookings');
      await expect(alert).toBeVisible();
      // The count decides the verb (design D8: "1 booking still holds…" / "2 bookings still hold…"): assert the
      // part that does not depend on it.
      await expect(alert).toContainText(/bookings? still holds? this service\./);
      await expect(alert).toContainText('They are kept — move or cancel them if needed.');
      // One line for every future BOOKED booking that holds Shave: this file's and any other the stack holds.
      const held = Number(
        sql(
          `SELECT count(DISTINCT b.id) FROM bookings b JOIN booking_items i ON i.booking_id = b.id
           WHERE b.status = 1 AND i.service_id = ${SERVICE('Shave')} AND b.business_date >= current_date;`,
        ).trim(),
      );
      await expect(alert.getByTestId('booking-warning-line')).toHaveCount(held);
      const link = alert.locator(`a[href="/bookings/${booking}"]`);
      await expect(link).toHaveText('Open booking');

      // The alert is readable and reachable (AD-QA-03).
      const { violations } = await new AxeBuilder({ page })
        .include('[data-testid="booking-warnings"]')
        .withTags(WCAG_21_AA)
        .analyze();
      expect(violations.map(({ id }) => id)).toStrictEqual([]);

      await link.click();
      await expect(page).toHaveURL(new RegExp(`/bookings/${booking}$`));
      // Nothing was changed: still BOOKED (1) with 8,000 + 3,000.
      expect(sql(`SELECT status FROM bookings WHERE id = '${booking}';`).trim()).toBe('1');
      expect(
        sql(
          `SELECT sum(unit_price_amount) FROM booking_items WHERE booking_id = '${booking}';`,
        ).trim(),
      ).toBe('11000');
    } finally {
      sql(`UPDATE services SET status = 1 WHERE id = '${shave}';`);
      removeBooking(booking);
      await context.close();
    }
  });

  test('6.1 — Ma Hnin un-ticks Ko Min × Haircut: the line names the barber and the service', async ({
    browser,
  }) => {
    const booking = insertBooking(randomDay(), [['Haircut', 8000, 30]]);
    const rows = sql(
      `SELECT id, coalesce(effective_to::text, ''), home_allowed FROM employee_service_eligibilities
       WHERE employee_id = '${KO_MIN}' AND service_id = ${SERVICE('Haircut')};`,
    )
      .trim()
      .split('\n')
      .filter((row) => row !== '')
      .map((row) => {
        const [id = '', to = '', home = ''] = row.split('|');
        return { id, to, home };
      });
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    try {
      await page.goto('/settings/eligibility');
      await expect(page.getByTestId('eligibility-screen')).toBeVisible();
      await page.getByRole('checkbox', { name: 'Ko Min can do Haircut', exact: true }).click();
      await page.getByTestId('eligibility-save').click();

      const alert = page.getByTestId('booking-warning-not_eligible_with_bookings');
      await expect(alert).toBeVisible();
      await expect(alert).toContainText('no longer does this service here');
      const line = alert.getByTestId('booking-warning-line').filter({
        has: page.locator(`a[href="/bookings/${booking}"]`),
      });
      await expect(line).toContainText('Ko Min · Haircut · Open booking');
    } finally {
      // Ko Min's Haircut rows go back to what they were: the rows the save added are removed, the others reopened.
      const before = rows.map(({ id }) => `'${id}'`).join(', ');
      sql(
        (before === ''
          ? ''
          : `DELETE FROM employee_service_eligibilities WHERE employee_id = '${KO_MIN}' AND service_id = ${SERVICE('Haircut')} AND id NOT IN (${before});`) + // hard-delete: CG-TEST-09 — test set-up: the row the un-tick added
          rows
            .map(
              ({ id, to, home }) =>
                `UPDATE employee_service_eligibilities SET effective_to = ${to === '' ? 'NULL' : `'${to}'`}, home_allowed = ${home === 't' ? 'true' : 'false'} WHERE id = '${id}';`,
            )
            .join(''),
      );
      removeBooking(booking);
      await context.close();
    }
  });
});
