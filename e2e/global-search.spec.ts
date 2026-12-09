import { randomUUID } from 'node:crypto';

import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  clearOpenVisits,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-global-search task 4.1 (part B2) — the search box end to end on the stack (AD-NAV-05 · AD-NAV-06 · AD-LAY-01 ·
// AD-A11Y-04 · D-SRC-01 · AD-QA-01 · owners GS-A / GS-B / GS5 · CG-TEST-06). Ma Hnin (1280 × 800) presses Ctrl + K,
// types Ma Su's phone and opens her booking (the address gains `drawer=booking:<id>`), then types the receipt
// number of a sale Ko Aung finished and opens the sale; Ko Aung (360 × 800) opens the full-screen search and
// sees Customers and Bookings only. MM and EN; axe on the open results. Elements by test id or role, never by
// text. The real clock runs and no booking endpoint exists yet (add-staff-booking), so Ma Su's booking is
// written by the spec for a date well ahead and removed again; the sale is a walk-in finished through the
// API. The booking drawer itself comes with add-staff-booking: this spec checks the address it listens to.
// Code requests in this file: 2 (Ma Hnin, Ko Aung), verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const MA_SU_PHONE = '7712 3456';
const MA_SU_E164 = '+95977123456';

let hnin: Session;
let aung: Session;
let aungApi: APIRequestContext;
let customerId: string;
let bookingId: string;
let sale: { id: string; number: string };

const me = z.object({ branches_in_scope: z.array(z.object({ id: z.string() })) });
const services = z.object({ items: z.array(z.object({ id: z.string() })) });
const methods = z.object({ items: z.array(z.object({ id: z.string(), code: z.string() })) });
const visit = z.object({
  id: z.string(),
  sale: z.object({ id: z.string(), total_amount: z.number() }),
});
const finished = z.object({ id: z.string(), receipt_number: z.string() });

/** Ko Aung's walk-in, finished through the API: Haircut, KBZPay, no change (as receipts.spec.ts). */
async function finishWalkIn(): Promise<{ id: string; number: string }> {
  await clearOpenVisits(aungApi);
  const branch =
    (await readJson(me, await aungApi.get('/api/v1/me'))).branches_in_scope[0]?.id ?? '';
  const service =
    (
      await readJson(
        services,
        await aungApi.get(`/api/v1/services?branch_id=${branch}&pricing_mode=1&limit=100`),
      )
    ).items[0]?.id ?? '';
  const kbzpay =
    (await readJson(methods, await aungApi.get('/api/v1/payment-methods'))).items.find(
      (method) => method.code === 'KBZPAY',
    )?.id ?? '';
  const started = await readJson(
    visit,
    await aungApi.post('/api/v1/visits', {
      headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
      data: { branch_id: branch, items: [{ service_id: service }] },
    }),
  );
  const total = started.sale.total_amount;
  await aungApi.post(`/api/v1/visits/${started.id}/complete`, { headers: APP_HEADERS, data: {} });
  await aungApi.post(`/api/v1/sales/${started.sale.id}/payments`, {
    headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
    data: { payment_method_id: kbzpay, amount: total, external_reference: 'KBZ0001234577' },
  });
  const done = await readJson(
    finished,
    await aungApi.post(`/api/v1/sales/${started.sale.id}/finish`, {
      headers: APP_HEADERS,
      data: { expected_total_amount: total },
    }),
  );
  return { id: done.id, number: done.receipt_number };
}

/** Ma Su's booking at B3 with Ko Aung, 20 days from today at 4:30 PM — BOOKED, so the search finds it. */
function insertBooking(): string {
  const id = randomUUID();
  sql(
    `INSERT INTO bookings (id, branch_id, customer_id, customer_name, booked_employee_id, channel,
                           created_by_user_id, starts_at, ends_at, block_starts_at, block_ends_at,
                           business_date, status, manage_token_hash)
     SELECT '${id}', b.id, c.id, c.name, e.id, 2, u.id,
            t.at, t.at + interval '30 minutes', t.at, t.at + interval '30 minutes',
            (t.at AT TIME ZONE 'Asia/Yangon')::date, 1, 'e2e-global-search-${id}'
     FROM branches b, customers c, employees e, users u,
          (SELECT ((now() AT TIME ZONE 'Asia/Yangon')::date + 20 + time '16:30') AT TIME ZONE 'Asia/Yangon' AS at) t
     WHERE b.code = 'B3' AND c.phone_normalized = '${MA_SU_E164}' AND e.employee_code = 'E004'
       AND u.email = 'kyawzin@point.test';`,
  );
  return id;
}

function removeBooking(id: string): void {
  // hard-delete: CG-TEST-09 — e2e set-up: the booking this spec wrote for itself; no other row points at it
  sql(`DELETE FROM bookings WHERE id = '${id}';`);
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 2 code requests (e2e/README.md).
  await restartApi(playwright);
  sql(
    `UPDATE customers SET status = 1, archived_at = NULL WHERE phone_normalized = '${MA_SU_E164}';`,
  );
  customerId = sql(`SELECT id FROM customers WHERE phone_normalized = '${MA_SU_E164}';`).trim();
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  aungApi = await apiAs(playwright, aung);
  sale = await finishWalkIn();
  bookingId = insertBooking();
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(async () => {
  removeBooking(bookingId);
  await aungApi.dispose();
});

/** The field of the top bar (from 768 px). */
const barField = (page: Page) => page.getByTestId('global-search-bar').getByRole('combobox');

/** The open results panel is clean for axe (WCAG 2.1 AA). */
async function panelViolations(page: Page, selector: string): Promise<string[]> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(WCAG_21_AA)
    .include(selector)
    .analyze();
  return violations.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

/** Waits until the dialog has stopped animating: axe blends a text with what is behind it while it fades in. */
async function dialogSettled(page: Page): Promise<void> {
  await page.getByRole('dialog').evaluate(async (dialog) => {
    await Promise.all(
      dialog.getAnimations({ subtree: true }).map((animation) => animation.finished),
    );
  });
}

test.describe('4.1 Ma Hnin at 1280 × 800 — Ctrl + K, Ma Su’s booking in the address, then the sale', () => {
  for (const language of ['my', 'en'] as const) {
    test(language.toUpperCase(), async ({ browser }) => {
      setLanguage(PEOPLE.hnin, language);
      const { context, page } = await pageAs(browser, hnin, DESKTOP);
      try {
        await page.goto('/today');
        await expect(barField(page)).toBeVisible();

        // The shortcut puts the focus in the field; Ma Su's phone finds her and her booking, nothing else.
        await page.keyboard.press('Control+k');
        await expect(barField(page)).toBeFocused();
        await barField(page).fill(MA_SU_PHONE);
        await expect(page.getByTestId(`search-option-customer-${customerId}`)).toBeVisible();
        await expect(page.getByTestId(`search-option-booking-${bookingId}`)).toBeVisible();
        await expect(page.getByTestId('search-group-sales')).toHaveCount(0);
        expect(await panelViolations(page, '[data-testid="global-search-panel"]')).toStrictEqual(
          [],
        );

        // ArrowDown twice and Enter: the booking opens over the page she was on.
        await barField(page).press('ArrowDown');
        await barField(page).press('ArrowDown');
        await barField(page).press('Enter');
        await expect(page).toHaveURL(new RegExp(`/today\\?drawer=booking:${bookingId}$`));
        // The detail opens as a drawer over Today (add-staff-booking B2); it holds the page, so Back closes it first
        // (AD-NAV-06) and the search bar answers again.
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page).toHaveURL(/\/today$/);

        // The sale: its receipt number finds it; choosing it opens the sale's page.
        await page.keyboard.press('Control+k');
        await barField(page).fill(sale.number);
        const option = page.getByTestId(`search-option-sale-${sale.id}`);
        await expect(option).toBeVisible();
        await expect(page.getByTestId('search-group-customers')).toHaveCount(0);
        expect(await panelViolations(page, '[data-testid="global-search-panel"]')).toStrictEqual(
          [],
        );
        await option.click();
        await expect(page).toHaveURL(new RegExp(`/sales/${sale.id}$`));

        // The recent searches of this tab: the receipt number above the phone (owner GS-B).
        await page.goto('/today');
        await barField(page).focus();
        const recent = page.getByTestId('search-recent');
        await expect(recent).toBeVisible();
        await expect(recent.getByRole('button').first()).toHaveText(sale.number);
        await expect(recent.getByRole('button')).toHaveCount(2);
        const stored = await page.evaluate(() => ({
          local: window.localStorage.length,
          session: window.sessionStorage.length,
        }));
        expect(stored.local).toBe(0);
        expect(stored.session).toBeGreaterThan(0);
      } finally {
        await context.close();
      }
    });
  }
});

test.describe('4.1 Ko Aung at 360 × 800 — the full-screen search: Customers and Bookings only', () => {
  for (const language of ['my', 'en'] as const) {
    test(language.toUpperCase(), async ({ browser }) => {
      setLanguage(PEOPLE.aung, language);
      const { context, page } = await pageAs(browser, aung, MOBILE);
      try {
        await page.goto('/today');
        await page.getByTestId('global-search-button').click();
        const sheet = page.getByRole('dialog');
        await expect(sheet).toBeVisible();
        const field = sheet.getByRole('combobox');
        await expect(field).toBeFocused();

        await field.fill(MA_SU_PHONE);
        await expect(sheet.getByTestId(`search-option-customer-${customerId}`)).toBeVisible();
        await expect(sheet.getByTestId(`search-option-booking-${bookingId}`)).toBeVisible();
        // The Barber seed holds no sale.view and no employee code: those groups are not there.
        await field.fill(sale.number);
        await expect(sheet.getByTestId('search-empty')).toBeVisible();
        await expect(sheet.getByTestId('search-group-sales')).toHaveCount(0);
        await expect(sheet.getByTestId('search-group-employees')).toHaveCount(0);
        await field.fill(MA_SU_PHONE);
        await expect(sheet.getByTestId('search-group-customers')).toBeVisible();
        await expect(sheet.getByTestId('search-group-sales')).toHaveCount(0);
        await expect(sheet.getByTestId('search-group-employees')).toHaveCount(0);
        await dialogSettled(page);
        expect(await panelViolations(page, '[role="dialog"]')).toStrictEqual([]);

        // No sideways scroll on the phone, and closing returns to the page.
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        await sheet.locator('[data-slot="panel-header"] button').click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page).toHaveURL(/\/today$/);
      } finally {
        await context.close();
      }
    });
  }
});
