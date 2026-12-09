import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';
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

// add-attendance-records tasks 6.6 and 7.1 (AD-ATT-02 / 03 / 04 · AD-A11Y-01 · AD-LAY-06 · CG-TEST-06) — Team ›
// Attendance from the desk. Ma Hnin (Manager · B3) enters Ko Min by hand for a few minutes just after midnight
// today — the real clock runs, so the times are chosen where "in the past" always holds — sees the evidence panel
// of his day beside the form, finds the record in *Records*, opens its drawer (a closed record: Correct and Void,
// no Clock out) and voids it with a reason; Ko Aung (a barber) gets
// the 403 page. Axe reads Today, Exceptions, Records, the drawer and the form at 1280 × 800 and 360 × 800.
// The excuse flow of the exceptions board is covered by its component test: the stack's real clock gives no
// deterministic exception to excuse. Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

let hnin: Session;
let aung: Session;
let hninApi: APIRequestContext;
let b3 = '';
let minId = '';
let today = '';

const me = z.object({
  branches_in_scope: z.array(z.object({ id: z.string(), code: z.string() })),
  system: z.object({ server_time: z.string() }),
});
const pickable = z.object({
  items: z.array(z.object({ id: z.string(), employee_code: z.string().nullable() })),
});
const records = z.object({
  items: z.array(z.object({ id: z.string(), method: z.number(), voided: z.boolean() })),
});

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hninApi = await apiAs(playwright, hnin);
  const scope = await readJson(me, await hninApi.get('/api/v1/me'));
  b3 = scope.branches_in_scope.find((branch) => branch.code === 'B3')?.id ?? '';
  // The server's Myanmar calendar date: `server_time` is written in Myanmar Time.
  today = scope.system.server_time.slice(0, 10);
  const people = await readJson(
    pickable,
    await hninApi.get(`/api/v1/employees/pickable?date=${today}&branch_id=${b3}`),
  );
  minId = people.items.find((person) => person.employee_code === 'E005')?.id ?? '';
  await voidManualEntries();
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(async () => {
  await voidManualEntries();
  await hninApi.dispose();
});

/** Ko Min's manual records of today still standing (an earlier run left one): voided through the API. */
async function voidManualEntries(): Promise<void> {
  const list = await readJson(
    records,
    await hninApi.get(
      `/api/v1/attendance/records?branch_id=${b3}&employee_id=${minId}&from=${today}&to=${today}&limit=100`,
    ),
  );
  for (const record of list.items.filter((item) => item.method === 2 && !item.voided)) {
    await hninApi.post(`/api/v1/attendance/records/${record.id}/void`, {
      headers: APP_HEADERS,
      data: { void_reason: 'e2e clean-up' },
    });
  }
}

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

test.describe('7.1 Ma Hnin at 1280 × 800 — enters Ko Min by hand, finds the record, voids it', () => {
  test('Add attendance with the evidence panel, then Records and the drawer', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'en');
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto('/team/attendance');
    await expect(page.getByTestId('team-attendance')).toBeVisible();
    await page.getByTestId('attendance-add').click();
    const form = page.getByTestId('add-attendance-form');
    await expect(form).toBeVisible();
    await form.getByTestId(`add-employee-${minId}`).click();
    // The evidence panel of his day sits under the form (a day with no visit says so).
    await expect(page.getByTestId('add-evidence')).toBeVisible();
    await form.getByTestId('add-clock-in').click();
    await page.getByTestId('add-clock-in-00:05').click();
    await form.getByTestId('add-clock-out').click();
    await page.getByTestId('add-clock-out-00:10').click();
    await form.getByTestId('add-reason-phone').click();
    await page.getByTestId('add-attendance-submit').click();
    // A warning (late, early) keeps the sheet open until it is read.
    const done = page.getByTestId('add-attendance-done');
    if (await done.isVisible({ timeout: 3_000 }).catch(() => false)) await done.click();
    await expect(page.getByTestId('add-attendance-form')).toHaveCount(0);

    await page.goto('/team/attendance?view=records');
    await page.getByTestId('attendance-view-records').click();
    const row = page.getByTestId(/^record-row-/).first();
    await expect(row).toBeVisible();
    await row.click();
    const drawer = page.getByTestId('record-drawer');
    await expect(drawer.getByTestId('record-manual-reason')).toBeVisible();
    // A closed record: Correct and Void, no Clock out.
    await expect(drawer.getByTestId('record-correct-action')).toBeVisible();
    await expect(drawer.getByTestId('record-clock-out-action')).toHaveCount(0);
    expect(await violations(page)).toStrictEqual([]);
    await drawer.getByTestId('record-void-action').click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByLabel('Reason').fill('Entered for the e2e');
    await dialog.getByRole('button', { name: 'Void' }).click();
    await expect(dialog).toHaveCount(0);
    await expect
      .poll(async () => {
        const list = await readJson(
          records,
          await hninApi.get(
            `/api/v1/attendance/records?branch_id=${b3}&employee_id=${minId}&from=${today}&to=${today}&include_voided=true&limit=100`,
          ),
        );
        return list.items.filter((item) => item.method === 2 && item.voided).length;
      })
      .toBeGreaterThan(0);
    await context.close();
  });

  test('Ko Aung, a barber, gets the 403 page', async ({ browser }) => {
    setLanguage(PEOPLE.aung, 'en');
    const { context, page } = await pageAs(browser, aung, DESKTOP);
    await page.goto('/team/attendance');
    await expect(page.getByTestId('refused-page')).toBeVisible();
    await context.close();
  });
});

test.describe('6.6 axe — Today, Exceptions, Records, the drawer and the form at 360 × 800 and 1280 × 800', () => {
  for (const [label, viewport] of [
    ['360 × 800', MOBILE],
    ['1280 × 800', DESKTOP],
  ] as const) {
    test(`the three views and the form at ${label}`, async ({ browser }) => {
      setLanguage(PEOPLE.hnin, 'en');
      const { context, page } = await pageAs(browser, hnin, viewport);
      await page.goto('/team/attendance');
      await expect(page.getByTestId('team-attendance')).toBeVisible();
      await expect(page.getByTestId('attendance-views')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await page.getByTestId('attendance-view-exceptions').click();
      await expect(page.getByTestId('exceptions-view')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await page.getByTestId('attendance-view-records').click();
      await expect(page.getByTestId('records-view')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await page.getByTestId('attendance-add').click();
      await expect(page.getByTestId('add-attendance-form')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await context.close();
    });
  }
});
