import type { Page } from '@playwright/test';

import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { looseObject, meClock, parseJson, readJson } from './helpers/json.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  DESKTOP,
  MOBILE,
  type Session,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-service-eligibility group 6 (6.1 – 6.4) — Settings › Eligibility and the employee page's Services tab end to end on the stack (AD-SVC-03 ·
// AD-PERM-02 · AD-LAY-06 · P2.ELG.02 · D-PLT-15 · CG-TEST-06). Elements by test id or role, never by text; the
// texts checked are the English ones the spec names. The stack runs on the real clock: "today" is the date the
// screen's From box shows, and the midnight case moves the screen's clock (`/me` → `system.server_time`) to the
// day before, so the API — which judges by its own clock — refuses the date.
// Code requests in this file: 2 (Ma Hnin, Ko Aung), verifies: 2 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = { hnin: 'hnin@point.test', aung: 'aung@point.test' } as const;

let hnin: Session;
let aung: Session;

test.beforeAll(async ({ playwright }) => {
  await restartApi(playwright);
  setLanguage(EMAIL.hnin, 'en');
  setLanguage(EMAIL.aung, 'en');
  hnin = await sessionOf(playwright, EMAIL.hnin);
  aung = await sessionOf(playwright, EMAIL.aung);
});
test.beforeEach(() => {
  walkinViolations.length = 0;
  // Ma Thida (E008) starts every flow without a row — a run of this file leaves two.
  sql(
    `DELETE FROM employee_service_eligibilities WHERE employee_id = (SELECT id FROM employees WHERE employee_code = 'E008');`, // hard-delete: CG-TEST-09 — test set-up: the rows a run left for Ma Thida
  );
});
test.afterEach(() => {
  expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
});

const eligibleBox = (page: Page, employee: string, service: string) =>
  page.getByRole('checkbox', { name: `${employee} can do ${service}`, exact: true });
const homeBox = (page: Page, employee: string, service: string) =>
  page.getByRole('checkbox', { name: `${employee} can do ${service} at home`, exact: true });
const tickedEligible = (page: Page) =>
  page.locator('[data-testid^="eligible-"][data-state="checked"]');

test.describe('add-service-eligibility · services-pricing · Settings › Eligibility end to end', () => {
  test('6.1 — Ma Hnin ticks Ma Thida × Haircut with Home and × Shave, saves, reloads and sees 10 ticked cells "from <today>" (1280 × 800, EN then MY)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    await page.goto('/settings/eligibility');
    await expect(page.getByTestId('eligibility-screen')).toBeVisible();
    await expect(tickedEligible(page)).toHaveCount(8);
    const today = await page.getByRole('textbox', { name: /From/ }).inputValue();

    await eligibleBox(page, 'Ma Thida', 'Haircut').click();
    await homeBox(page, 'Ma Thida', 'Haircut').click();
    await eligibleBox(page, 'Ma Thida', 'Shave').click();
    const saved = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().endsWith('/eligibilities/set'),
    );
    await page.getByTestId('eligibility-save').click();
    const answer = await saved;
    expect(answer.status()).toBe(200);
    const cells = await readJson(z.object({ cells: z.array(looseObject) }), answer);
    expect(cells.cells).toHaveLength(10);

    await page.reload();
    await expect(tickedEligible(page)).toHaveCount(10);
    await expect(page.getByText(`from ${today}`, { exact: true })).toHaveCount(2);
    await expect(homeBox(page, 'Ma Thida', 'Haircut')).toBeChecked();
    await expect(homeBox(page, 'Ma Thida', 'Shave')).not.toBeChecked();

    // The same table in Myanmar: the 10 ticked cells and the Save button are there.
    setLanguage(EMAIL.hnin, 'my');
    await page.reload();
    await expect(tickedEligible(page)).toHaveCount(10);
    await expect(page.getByTestId('eligibility-save')).toBeVisible();
    setLanguage(EMAIL.hnin, 'en');
    await context.close();
  });

  test('6.2 — Ma Hnin picks 30/Sep/2026 and gets a read-only grid with Ko Naing; Ko Aung has no Eligibility entry; the grid scrolls inside its card at 360 × 800', async ({
    browser,
  }) => {
    const manager = await pageAs(browser, hnin, DESKTOP);
    await manager.page.goto('/settings/eligibility?from=2026-09-30');
    await expect(manager.page.getByRole('rowheader', { name: /Ko Naing/ })).toBeVisible();
    await expect(manager.page.getByTestId('eligibility-save')).toHaveCount(0);
    await expect(manager.page.locator('[data-testid^="tick-row-"]')).toHaveCount(0);
    await expect(manager.page.locator('[data-testid^="tick-column-"]')).toHaveCount(0);
    for (const box of await manager.page.getByRole('checkbox').all()) {
      await expect(box).toBeDisabled();
    }
    await manager.context.close();

    const phone = await pageAs(browser, hnin, MOBILE);
    await phone.page.goto('/settings/eligibility');
    const firstRow = phone.page.getByRole('rowheader').first();
    await expect(firstRow).toBeVisible();
    // The page never scrolls sideways; the grid does, inside its card, and the first column stays.
    expect(
      await phone.page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
    ).toBe(true);
    const card = phone.page.locator('[data-slot="table-container"]');
    expect(
      await card.evaluate(
        (el: { scrollWidth: number; clientWidth: number }) => el.scrollWidth > el.clientWidth,
      ),
    ).toBe(true);
    await card.evaluate((el: { scrollLeft: number; scrollWidth: number }) =>
      Object.assign(el, { scrollLeft: el.scrollWidth }),
    );
    await expect(firstRow).toBeInViewport();
    await phone.context.close();

    const barber = await pageAs(browser, aung, MOBILE);
    await barber.page.goto('/more');
    await expect(barber.page.getByTestId('more')).toBeVisible();
    await expect(barber.page.getByTestId('more-settings-eligibility')).toHaveCount(0);
    await barber.page.goto('/settings/eligibility');
    await expect(barber.page.getByTestId('refused-page')).toBeVisible();
    await expect(barber.page.getByTestId('eligibility-screen')).toHaveCount(0);
    await barber.context.close();
  });

  test('6.3 — a screen whose clock reads 11:50 PM of the day before saves "today" and shows the effective_date_past alert, the ticks kept (1280 × 800)', async ({
    browser,
  }) => {
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    // The screen's clock is /me → system.server_time: move it to yesterday 11:50 PM (Myanmar time) so
    // "today" of the screen is a date the API's own clock has already left.
    await page.route('**/api/v1/me', async (route) => {
      const response = await route.fetch();
      const body = parseJson(
        z.object({ system: z.object({ server_time: z.string() }) }).loose(),
        await response.json(),
      );
      const real = parseJson(meClock, body).system.server_time.slice(0, 10);
      const yesterday = new Date(`${real}T00:00:00Z`);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      await route.fulfill({
        response,
        json: {
          ...body,
          system: { ...body.system, server_time: `${utcDateOf(yesterday)}T23:50:00+06:30` },
        },
      });
    });
    await page.goto('/settings/eligibility');
    await expect(page.getByTestId('eligibility-screen')).toBeVisible();
    await eligibleBox(page, 'Ma Thida', 'Haircut').click();
    const refused = page.waitForResponse((res) => res.url().endsWith('/eligibilities/set'));
    await page.getByTestId('eligibility-save').click();
    const answer = await refused;
    expect(answer.status()).toBe(422);
    expect((await readJson(z.object({ code: z.string() }), answer)).code).toBe(
      'effective_date_past',
    );
    await expect(page.getByTestId('eligibility-alert')).toBeVisible();
    await expect(eligibleBox(page, 'Ma Thida', 'Haircut')).toBeChecked();
    await context.close();
  });

  test("6.4 — Ma Hnin opens Ko Aung's employee page: the Services tab lists his four B3 services; after a Home change History shows two Haircut rows (1280 × 800)", async ({
    browser,
  }) => {
    const koAung = sql(`SELECT id FROM employees WHERE employee_code = 'E004';`).trim();
    const haircut = `(SELECT id FROM services WHERE name_en = 'Haircut')`;
    const { context, page } = await pageAs(browser, hnin, DESKTOP);
    try {
      await page.goto(`/employees/${koAung}?tab=services`);
      await expect(page.getByTestId('employee-tab-services')).toBeVisible();
      const rows = page.locator('[data-testid^="eligibility-row-"]');
      // Haircut, Shave and Hair wash (module 070) and Hair colour, which Ko Aung may do at B3 (module 110).
      await expect(rows).toHaveCount(4);
      for (const service of ['Haircut', 'Shave', 'Hair wash', 'Hair colour']) {
        await expect(
          page.getByTestId('employee-services').getByText(service, { exact: true }),
        ).toHaveCount(1);
      }
      await expect(page.locator('[data-testid^="eligibility-home-"]').first()).toHaveText('—');

      // A Home change from today splits Ko Aung's Haircut row in two.
      await page.goto('/settings/eligibility');
      await expect(page.getByTestId('eligibility-screen')).toBeVisible();
      await homeBox(page, 'Ko Aung', 'Haircut').click();
      const saved = page.waitForResponse(
        (res) => res.request().method() === 'POST' && res.url().endsWith('/eligibilities/set'),
      );
      await page.getByTestId('eligibility-save').click();
      expect((await saved).status()).toBe(200);
      // The 200 comes before the grid resets to the saved ticks, and until then the unsaved-changes guard still
      // holds its `beforeunload` question, which cancels the next navigation (net::ERR_ABORTED): wait until a
      // `beforeunload` event nobody cancels shows the guard is disarmed (as e2e/company.spec.ts does).
      await expect
        .poll(() =>
          page.evaluate(() => {
            const leaving = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(leaving);
            return leaving.defaultPrevented;
          }),
        )
        .toBe(false);

      await page.goto(`/employees/${koAung}?tab=services`);
      await expect(rows).toHaveCount(4);
      await page.getByTestId('employee-services-history').click();
      await expect(rows).toHaveCount(5);
      await expect(
        page.getByTestId('employee-services').getByText('Haircut', { exact: true }),
      ).toHaveCount(2);
      await expect(page.locator('[data-testid^="eligibility-until-"]')).toHaveCount(1);
    } finally {
      // Ko Aung's Haircut row goes back to the one fixture row (open, Home off) for the files that follow.
      sql(
        `DELETE FROM employee_service_eligibilities WHERE employee_id = '${koAung}' AND service_id = ${haircut} AND effective_from > '2026-09-01';` + // hard-delete: CG-TEST-09 — test set-up: the row a Home change added
          `UPDATE employee_service_eligibilities SET effective_to = NULL, home_allowed = false WHERE employee_id = '${koAung}' AND service_id = ${haircut} AND effective_from = '2026-09-01';`,
      );
      await context.close();
    }
  });
});
