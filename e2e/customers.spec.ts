import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { restartApi, sql } from './helpers/stack.js';
import {
  DESKTOP,
  MOBILE,
  type Session,
  apiAs,
  clearOpenVisits,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-customer-management tasks 5.1 – 5.3 — the customer screens end to end on the stack (P3.CUS.01 / 03 /
// 05 – 08 · AD-NAV-01 · AD-CUS-01 / 02 · P3-RULE-03 · D-CUS-01). Ko Aung (360 × 800) adds Ko Phyo, finds him,
// tries Ma Su's phone and opens her from the alert; Ko Aung finishes a walk-in with Ma Su's phone and Ma Hnin
// (1280 × 800) reads her page and edits the notes; U Kyaw Zin deactivates and re-activates Ma Su and archives
// and restores Ko Phyo. The file runs before walkin.spec.ts (alphabetical), which also uses Ko Phyo's phone, so
// Ko Phyo is removed again at the end while he has no sale. The statistics are compared with what the API
// said before the visit, so a second run on the same database still passes. Elements by test id or role,
// never by text (CG-TEST-06). Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = { aung: 'aung@point.test', hnin: 'hnin@point.test', kyawZin: 'kyawzin@point.test' };
const MA_SU_PHONE = '09 7712 3456';
const KO_PHYO_E164 = '+95945001122';

let aung: Session;
let hnin: Session;
let admin: Session;
let aungApi: APIRequestContext;
let hninApi: APIRequestContext;

const listBody = z.object({ items: z.array(z.object({ id: z.string() })) });
const detailBody = z.object({
  stats: z.object({ visit_count: z.number(), total_spent_amount: z.number() }),
});

/** Ko Phyo is removed only while no sale or booking points at him. */
function removeKoPhyo(): void {
  sql(
    // hard-delete: CG-TEST-09 — e2e set-up: Ko Phyo is re-created by the spec itself (walkin.spec.ts adds him too)
    `DELETE FROM customers c WHERE c.phone_normalized = '${KO_PHYO_E164}' AND NOT EXISTS (SELECT 1 FROM sales s WHERE s.customer_id = c.id) AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id);`,
  );
}

function reviveMaSu(): void {
  sql(
    `UPDATE customers SET status = 1, archived_at = NULL WHERE phone_normalized = '+95977123456';`,
  );
}

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  for (const email of Object.values(EMAIL)) setLanguage(email, 'en');
  aung = await sessionOf(playwright, EMAIL.aung);
  hnin = await sessionOf(playwright, EMAIL.hnin);
  admin = await sessionOf(playwright, EMAIL.kyawZin);
  aungApi = await apiAs(playwright, aung);
  hninApi = await apiAs(playwright, hnin);
  removeKoPhyo();
  reviveMaSu();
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
  reviveMaSu();
  removeKoPhyo();
});

/** The one customer a search finds, through the API (the screens are not used to look him up). */
async function idOfSearch(query: string): Promise<string> {
  const res = await hninApi.get(`/api/v1/customers?q=${query}`);
  const { items } = await readJson(listBody, res);
  const first = items[0];
  if (first === undefined) throw new Error(`No customer matches ${query}`);
  return first.id;
}

const maSuId = (): Promise<string> => idOfSearch('7712%203456');

async function statsOfMaSu(): Promise<{ visits: number; total: number }> {
  const res = await hninApi.get(`/api/v1/customers/${await maSuId()}`);
  const { stats } = await readJson(detailBody, res);
  return { visits: stats.visit_count, total: stats.total_spent_amount };
}

const nameInput = (page: Page) => page.getByTestId('customer-field-name').getByRole('textbox');
const phoneInput = (page: Page) => page.getByTestId('customer-field-phone').getByRole('textbox');
const rows = (page: Page) => page.locator('[data-testid^="customer-row-"]');
const moreMenu = (page: Page) =>
  page.locator('[data-slot="page-actions"] button[aria-haspopup="menu"]');
/** The status chips of the list, in order: Active, Inactive. */
const chip = (page: Page, index: number) =>
  page.locator('[data-slot="status-chips"] button').nth(index);

test.describe('5.1 Ko Aung adds Ko Phyo at 360 × 800', () => {
  test('Customers in the bottom navigation → add → search → the taken phone opens Ma Su', async ({
    browser,
  }) => {
    const id = await maSuId();
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/today');
    await expect(page.getByTestId('today')).toBeVisible();
    await page.locator('[data-slot="bottom-nav"] a[href="/customers"]').click();
    await expect(page.getByTestId('customers-list')).toBeVisible();

    await page.getByTestId('customer-new').click();
    await expect(page.getByTestId('customer-form')).toBeVisible();
    await nameInput(page).fill('Ko Phyo');
    await phoneInput(page).fill('09 4500 1122');
    await page.getByTestId('customer-save').click();
    await expect(page.getByTestId('customer-header')).toBeVisible();

    await page.locator('[data-slot="bottom-nav"] a[href="/customers"]').click();
    await page.getByRole('searchbox').fill('4500 1122');
    await expect(rows(page)).toHaveCount(1);

    await page.goto('/customers/new');
    await nameInput(page).fill('Su Su');
    await phoneInput(page).fill(MA_SU_PHONE);
    await page.getByTestId('customer-save').click();
    await expect(page.getByTestId('customer-phone-taken')).toBeVisible();
    await page.getByTestId('customer-open-existing').click();
    await page.getByTestId('unsaved-discard').click();
    await expect(page).toHaveURL(new RegExp(`/customers/${id}$`));
    await expect(page.getByTestId('customer-header')).toBeVisible();
    await context.close();
  });
});

test.describe('5.2 A walk-in finish shows in Ma Su’s history', () => {
  test('Ko Aung finishes Haircut 10,000 with Ma Su’s phone; Ma Hnin reads the page and edits the notes', async ({
    browser,
  }) => {
    const before = await statsOfMaSu();
    await clearOpenVisits(aungApi);
    const visit = await pageAs(browser, aung, MOBILE);
    await visit.page.goto('/visits/new');
    await visit.page.getByTestId('arrival-walk-in').click();
    await visit.page.getByTestId('start-chips').getByRole('button').first().click();
    await visit.page.getByTestId('start-submit').click();
    await expect(visit.page.getByTestId('visit-in-progress')).toBeVisible();
    await visit.page.getByTestId('visit-done').click();
    await expect(visit.page.getByTestId('checkout')).toBeVisible();
    await visit.page.getByTestId('pay-CASH').click();
    await visit.page.getByTestId('finish-phone').locator('input').fill(MA_SU_PHONE);
    await expect(visit.page.getByTestId('finish-customer')).toBeVisible();
    await visit.page.getByTestId('finish-submit').click();
    await expect(visit.page.getByTestId('success-panel')).toBeVisible();
    await visit.context.close();

    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto(`/customers/${await maSuId()}`);
    await expect(page.getByTestId('customer-overview')).toBeVisible();
    await expect(page.getByTestId('customer-stat-visits')).toContainText(String(before.visits + 1));
    await expect(page.getByTestId('customer-scope-note')).toBeVisible();
    if (before.visits === 0) {
      await expect(page.getByTestId('customer-stat-totalSpent')).toContainText('10,000');
      await expect(page.getByTestId('customer-stat-preferredBarber')).toContainText('–');
    }

    await page.getByTestId('customer-tab-history').click();
    await expect(
      page.locator('[data-testid="customer-timeline-entry"][data-entry-type="visit"]').first(),
    ).toBeVisible();

    await page.getByTestId('customer-edit').click();
    await expect(page.getByTestId('customer-form')).toBeVisible();
    const notes = `Prefers a short fade ${Date.now()}`;
    await page.getByTestId('customer-field-notes').getByRole('textbox').fill(notes);
    await page.getByTestId('customer-save').click();
    await expect(page.getByTestId('customer-form')).toHaveCount(0);
    await page.getByTestId('customer-tab-overview').click();
    await expect(page.getByTestId('customer-notes')).toContainText(notes);
    await context.close();
  });
});

test.describe('5.3 U Kyaw Zin deactivates, archives and restores at 1280 × 800', () => {
  test('Ma Su Inactive and Active again; Ko Phyo archived with a note, found with Show archived, restored', async ({
    browser,
  }) => {
    const id = await maSuId();
    const phyoId = await idOfSearch('4500%201122');
    const { context, page } = await pageAs(browser, admin, DESKTOP);
    const row = (customerId: string) => page.getByTestId(`customer-row-${customerId}`);
    await page.goto(`/customers/${id}`);
    await page.getByTestId('customer-deactivate').click();
    await expect(page.getByTestId('customer-status-badge')).toBeVisible();
    await expect(page.getByTestId('customer-reactivate')).toBeVisible();

    // The default list is the Active customers only; the Inactive chip shows Ma Su (by id, so a search
    // typed before the page hydrates cannot change the answer).
    await page.goto('/customers');
    await expect(page.getByTestId('customers-list')).toBeVisible();
    await expect(row(phyoId)).toBeVisible();
    await expect(row(id)).toHaveCount(0);
    await chip(page, 1).click();
    await expect(row(id)).toBeVisible();

    await page.goto(`/customers/${id}`);
    await page.getByTestId('customer-reactivate').click();
    await expect(page.getByTestId('customer-deactivate')).toBeVisible();
    await expect(page.getByTestId('customer-status-badge')).toHaveCount(0);

    await page.goto(`/customers/${phyoId}`);
    await moreMenu(page).click();
    await page.getByTestId('customer-archive').click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('textbox').fill('Asked to be removed');
    await dialog.getByRole('button').last().click();
    await expect(page.getByTestId('customer-restore')).toBeVisible();
    await expect(page.getByTestId('customer-edit')).toHaveCount(0);

    await page.goto('/customers');
    await expect(row(id)).toBeVisible();
    await expect(row(phyoId)).toHaveCount(0);
    await page.getByTestId('customer-filter-archived').click();
    await expect(row(phyoId)).toBeVisible();

    await page.goto(`/customers/${phyoId}`);
    await page.getByTestId('customer-restore').click();
    await expect(page.getByTestId('customer-archive')).toHaveCount(0);
    await moreMenu(page).click();
    await expect(page.getByTestId('customer-archive')).toBeVisible();
    await context.close();
  });
});
