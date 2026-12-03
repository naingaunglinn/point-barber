import { randomInt } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
import {
  MOBILE,
  PEOPLE,
  type Session,
  apiAs,
  pageAs,
  sessionOf,
  setLanguage,
  walkinViolations,
} from './helpers/walkin.js';

// add-leave-requests task 7.3 (spec "My leave and the request form" · "Team › Leave for holders of a leave
// code" · "Who may cancel a leave depends on its status" · AD-LV-01 · AD-STATE-04 · P2-RULE-09 ·
// CG-TEST-06) — Ko Aung at 360 × 800: he asks for the afternoon of a day he already has off and sees the
// overlap message; he cancels a PENDING leave of his own; and he opens /team/leave and gets the forbidden
// page. The leaves are created through the API on days picked at random within the next two years: the
// database keeps its leaves between runs, and a fixed day would meet the overlap of an earlier run.
// Elements by test id or role, never by text. Code requests in this file: 1, verifies: 1 (≤ 8 each —
// e2e/README.md).

test.describe.configure({ mode: 'serial' });

let aung: Session;
let aungApi: APIRequestContext;
let paidType: string;

const types = z.object({
  items: z.array(z.object({ id: z.string(), name_en: z.string().nullable() })),
});
const created = z.object({ id: z.string(), status: z.number() });

/** A day 60 – 760 days ahead (UTC calendar; far enough from today that the 7-day look-back never matters). */
function randomDay(): string {
  const day = new Date();
  day.setUTCDate(day.getUTCDate() + 60 + randomInt(700));
  return utcDateOf(day);
}

async function requestFullDay(day: string): Promise<string> {
  const res = await aungApi.post('/api/v1/leaves', {
    headers: APP_HEADERS,
    data: { leave_type_id: paidType, start_date: day, end_date: day, day_portion: 1 },
  });
  expect(res.status()).toBe(201);
  return (await readJson(created, res)).id;
}

/** `2027-03-04` → `04/03/2027`, the way a person types it into the date field. */
const typed = (day: string) => day.split('-').reverse().join('/');

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code request (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  aungApi = await apiAs(playwright, aung);
  const list = await readJson(types, await aungApi.get('/api/v1/leave-types?status=1'));
  const paid = list.items.find((item) => item.name_en === 'Paid leave');
  if (paid === undefined) throw new Error('The fixture leave type Paid leave is missing');
  paidType = paid.id;
  setLanguage(PEOPLE.aung, 'en');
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
});

test.describe('7.3 Ko Aung at 360 × 800', () => {
  test('the afternoon of a day he already has off — the overlap message, the form stays open', async ({
    browser,
  }) => {
    const day = randomDay();
    await requestFullDay(day);
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/me/leave');
    await page.getByTestId('leave-request').click();
    await expect(page.getByTestId('leave-form')).toBeVisible();
    await page.getByTestId(`leave-type-${paidType}`).click();
    const start = page.getByTestId('leave-field-start_date').getByRole('textbox');
    await start.fill(typed(day));
    await start.blur();
    await page.getByTestId('leave-portion-afternoon').click();
    await page.getByTestId('leave-submit').click();
    await expect(page.getByTestId('leave-alert')).toBeVisible();
    // The input is kept: the form is still there with the afternoon chosen.
    await expect(page.getByTestId('leave-form')).toBeVisible();
    await expect(page.getByTestId('leave-portion-afternoon')).toBeChecked();
    await context.close();
  });

  test('he cancels a PENDING leave of his own — the row loses its actions and the leave is CANCELLED', async ({
    browser,
  }) => {
    const id = await requestFullDay(randomDay());
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/me/leave');
    await expect(page.getByTestId(`leave-row-${id}`)).toBeVisible();
    await page.getByTestId(`leave-cancel-${id}`).click();
    // The confirmation: Keep leave, then the verb.
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(page.getByTestId(`leave-cancel-${id}`)).toHaveCount(0);
    await expect(page.getByTestId(`leave-edit-${id}`)).toHaveCount(0);
    const stored = await readJson(created, await aungApi.get(`/api/v1/leaves/${id}`));
    expect(stored.status).toBe(0);
    await context.close();
  });

  test('he opens /team/leave — the forbidden page, with a link Home', async ({ browser }) => {
    const { context, page } = await pageAs(browser, aung, MOBILE);
    await page.goto('/team/leave');
    await expect(page.getByTestId('refused-page')).toBeVisible();
    await expect(page.getByTestId('team-leave')).toHaveCount(0);
    await context.close();
  });
});
