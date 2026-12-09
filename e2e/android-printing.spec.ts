import { randomUUID } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';
import {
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

// add-android-shell group 6.1 (AD-POS-13 · design D5/D10) — in a browser nothing can print: Ko Aung's finished
// sale (Haircut, KBZPay) shows the hint "To print, open this sale on an Android phone" and no Print
// receipt button, and the printer page says it needs the Android app. Chrome at 360 × 800, Myanmar and English.
// The return page of the hand-off (`/auth/handoff?done=1`) and the /install APK step are not in this change's
// web part yet (A2 has neither page), so they are not checked here. Elements by test id (CG-TEST-06).
// Code requests in this file: 1, verifies: 0 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

let aungApi: APIRequestContext;
let aung: Session;
let saleId: string;

const me = z.object({ branches_in_scope: z.array(z.object({ id: z.string() })) });
const services = z.object({ items: z.array(z.object({ id: z.string() })) });
const methods = z.object({ items: z.array(z.object({ id: z.string(), code: z.string() })) });
const visit = z.object({
  id: z.string(),
  sale: z.object({ id: z.string(), total_amount: z.number() }),
});
const finished = z.object({ id: z.string() });

/** Ko Aung's walk-in, finished through the API: Haircut, KBZPay (its own reference — receipts.spec.ts holds KBZ0001234598). */
async function finishWalkIn(): Promise<string> {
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
    data: { payment_method_id: kbzpay, amount: total, external_reference: 'KBZ0001234588' },
  });
  const done = await readJson(
    finished,
    await aungApi.post(`/api/v1/sales/${started.sale.id}/finish`, {
      headers: APP_HEADERS,
      data: { expected_total_amount: total },
    }),
  );
  return done.id;
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code request (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  aungApi = await apiAs(playwright, aung);
  saleId = await finishWalkIn();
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

test.describe('6.1 a browser cannot print — the hint, no button, the printer page says so', () => {
  for (const [name, language] of [
    ['MM', 'my'],
    ['EN', 'en'],
  ] as const) {
    test(name, async ({ browser }) => {
      setLanguage(PEOPLE.aung, language);
      const { context, page } = await pageAs(browser, aung, MOBILE);
      await page.goto(`/sales/${saleId}`);
      await expect(page.getByTestId('finished-sale')).toBeVisible();
      await expect(page.getByTestId('print-hint')).toBeVisible();
      await expect(page.getByTestId('print-receipt')).toHaveCount(0);
      await page.goto(`/receipts/sale/${saleId}`);
      await expect(page.getByTestId('receipt-page')).toBeVisible();
      await expect(page.getByTestId('print-hint')).toBeVisible();
      await expect(page.getByTestId('print-receipt')).toHaveCount(0);
      // No capability: the menu entries are hidden and the page itself is the "needs the Android app" state.
      await page.goto('/more');
      await expect(page.getByTestId('more-printer')).toHaveCount(0);
      await page.goto('/printer');
      await expect(page.getByTestId('printer-screen')).toBeVisible();
      await expect(page.getByTestId('printer-current')).toHaveCount(0);
      await expect(page.getByTestId('printer-list')).toHaveCount(0);
      await context.close();
    });
  }
});
