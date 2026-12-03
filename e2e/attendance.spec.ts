import { AxeBuilder } from '@axe-core/playwright';
import type { APIRequestContext, BrowserContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { shiftDeviceClock } from './helpers/device-clock.js';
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

// add-attendance-clock group 7 (AD-ATT-01 · AD-QR-02 · AD-TODAY-01 · AD-A11Y-01 · AD-LAY-06 · CG-TEST-06) — the
// clock from the phone and the Branch QR from the desk. Ko Aung opens the address of B3's poster at 360 × 800 in
// Myanmar and English with the position set by Playwright (B3 is 16.8000000, 96.1500000, radius 100 m): 240 m
// away he is refused, at the door he clocks in (the Today chip follows) and out; with location blocked he gets
// the steps; with the phone's clock two hours ahead the result and *My attendance* still show the server's
// time. At 1280 × 800 Ma Hnin regenerates B3's code (Ko Aung's old poster is "replaced", his menu has no
// *Branch QR*) and U Kyaw Zin revokes it. The real clock runs, so nothing here assumes a time of day: the
// expected time is read back from the API. Elements by test id or role (CG-TEST-06).
// Code requests in this file: 3, verifies: 3 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const KYAW_ZIN = 'kyawzin@point.test';
const WCAG_21_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
/** B3 is at 16.8000000, 96.1500000 (fixture 330); 44 m north of it is inside the 100 m radius. */
const AT_THE_DOOR = { latitude: 16.8004, longitude: 96.15, accuracy: 10 } as const;
/** 0.00216° north of B3 is about 240 m. */
const TOO_FAR = { latitude: 16.80216, longitude: 96.15, accuracy: 10 } as const;
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

let aung: Session;
let hnin: Session;
let kyawZin: Session;
let aungApi: APIRequestContext;
let hninApi: APIRequestContext;
let zinApi: APIRequestContext;
let b3 = '';
let token = '';

const me = z.object({ branches_in_scope: z.array(z.object({ id: z.string(), code: z.string() })) });
const qr = z.object({ active: z.object({ token: z.string() }).nullable() });
const status = z.object({ open_record: z.object({ clock_in_at: z.string() }).nullable() });

/** `2026-12-03T10:42:00+06:30` → `10:42 AM` — the instant is already written in Myanmar Time. */
function clockText(instant: string): string {
  const hours = Number(instant.slice(11, 13));
  return `${hours % 12 === 0 ? 12 : hours % 12}:${instant.slice(14, 16)} ${hours < 12 ? 'AM' : 'PM'}`;
}

async function activeToken(api: APIRequestContext): Promise<string | null> {
  return (
    (await readJson(qr, await api.get(`/api/v1/branches/${b3}/attendance-qr`))).active?.token ??
    null
  );
}

/** Ko Aung's clock, closed through the API when an earlier run left it open. */
async function clockedOut(): Promise<void> {
  const { open_record: open } = await readJson(
    status,
    await aungApi.get('/api/v1/me/attendance/status'),
  );
  if (open === null) return;
  const out = await aungApi.post('/api/v1/me/attendance/clock-out', {
    headers: APP_HEADERS,
    data: { latitude: AT_THE_DOOR.latitude, longitude: AT_THE_DOOR.longitude, accuracy_meters: 10 },
  });
  if (out.status() !== 200) throw new Error(`clock-out answered ${out.status()}`);
}

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's 3 code requests (e2e/README.md).
  await restartApi(playwright);
  aung = await sessionOf(playwright, PEOPLE.aung);
  hnin = await sessionOf(playwright, PEOPLE.hnin);
  kyawZin = await sessionOf(playwright, KYAW_ZIN);
  aungApi = await apiAs(playwright, aung);
  hninApi = await apiAs(playwright, hnin);
  zinApi = await apiAs(playwright, kyawZin);
  const scope = await readJson(me, await hninApi.get('/api/v1/me'));
  b3 = scope.branches_in_scope.find((branch) => branch.code === 'B3')?.id ?? '';
  // B3 needs an active code; Ma Hnin (Manager · B3) may issue one.
  if ((await activeToken(hninApi)) === null) {
    const issued = await hninApi.post(`/api/v1/branches/${b3}/attendance-qr`, {
      headers: APP_HEADERS,
    });
    if (issued.status() !== 201) throw new Error(`issue answered ${issued.status()}`);
  }
  token = (await activeToken(hninApi)) ?? '';
  await clockedOut();
});
test.afterEach(() => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
  }
});
test.afterAll(async () => {
  await clockedOut();
  // U Kyaw Zin's revoke leaves B3 without a code; a later run (or the poster) needs one.
  if ((await activeToken(hninApi)) === null) {
    await hninApi.post(`/api/v1/branches/${b3}/attendance-qr`, { headers: APP_HEADERS });
  }
  await Promise.all([aungApi.dispose(), hninApi.dispose(), zinApi.dispose()]);
});

async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(WCAG_21_AA).analyze();
  return found.map(
    ({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(' | ')}`,
  );
}

async function phoneAt(
  browser: Parameters<typeof pageAs>[0],
  position: { latitude: number; longitude: number; accuracy: number },
  permissions: Parameters<BrowserContext['grantPermissions']>[0] = ['geolocation', 'camera'],
): Promise<{ context: BrowserContext; page: Page }> {
  const opened = await pageAs(browser, aung, MOBILE);
  await opened.context.grantPermissions(permissions);
  await opened.context.setGeolocation(position);
  return opened;
}

for (const [name, language] of [
  ['MM', 'my'],
  ['EN', 'en'],
] as const) {
  test.describe(`7.1 Ko Aung at 360 × 800 (${name}) — the poster, too far, the door, the chip, Clock out`, () => {
    test('too far, then at the door; the Today chip; Clock out', async ({ browser }) => {
      setLanguage(PEOPLE.aung, language);
      const { context, page } = await phoneAt(browser, TOO_FAR);
      await page.goto(`/clock?t=${token}`);
      const refused = page.getByTestId('clock-refused');
      await expect(refused).toBeVisible();
      await expect(refused).toHaveAttribute('data-code', 'too_far');
      expect(await violations(page)).toStrictEqual([]);
      // The token left the address before the request (D8), and nothing was stored.
      expect(page.url()).not.toContain(token);
      await context.setGeolocation(AT_THE_DOOR);
      await refused.getByRole('button').click();
      await expect(page.getByTestId('clock-done')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await page.goto('/today');
      await expect(page.getByTestId('clock-chip')).toBeVisible();
      await page.goto('/me/clock');
      await page.getByTestId('clock-out').click();
      await expect(page.getByTestId('clock-done')).toBeVisible();
      await expect(page.getByTestId('clock-in')).toHaveCount(0);
      await context.close();
    });
  });
}

test.describe('7.1 Ko Aung — location denied, and the phone’s clock two hours ahead', () => {
  test('location blocked: the explanation, then the steps (360 × 800, EN)', async ({ browser }) => {
    setLanguage(PEOPLE.aung, 'en');
    // The camera is granted, the location is not: the explanation first, then the browser refuses.
    const { context, page } = await phoneAt(browser, AT_THE_DOOR, ['camera']);
    await page.goto(`/clock?t=${token}`);
    await expect(page.getByTestId('clock-explain')).toBeVisible();
    expect(await violations(page)).toStrictEqual([]);
    await page.getByTestId('clock-explain').getByRole('button').click();
    await expect(page.getByTestId('clock-location-denied')).toBeVisible({ timeout: 20_000 });
    expect(await violations(page)).toStrictEqual([]);
    await context.close();
  });

  test('the result and My attendance show the server’s time, not the phone’s', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.aung, 'en');
    const { context, page } = await phoneAt(browser, AT_THE_DOOR);
    await page.addInitScript(shiftDeviceClock, Date.now() + TWO_HOURS_MS);
    await page.goto(`/clock?t=${token}`);
    const done = page.getByTestId('clock-done');
    await expect(done).toBeVisible();
    const { open_record: open } = await readJson(
      status,
      await aungApi.get('/api/v1/me/attendance/status'),
    );
    const serverTime = clockText(open?.clock_in_at ?? '');
    await expect(done).toContainText(serverTime);
    await page.goto('/me/attendance');
    await expect(page.getByTestId('my-attendance-list')).toContainText(serverTime);
    expect(await violations(page)).toStrictEqual([]);
    await context.close();
    await clockedOut();
  });
});

test.describe('6.3 axe — the clock screens, My attendance and Branch QR at 360 × 800 and 1280 × 800', () => {
  for (const [label, viewport] of [
    ['360 × 800', MOBILE],
    ['1280 × 800', DESKTOP],
  ] as const) {
    test(`/me/clock and /me/attendance at ${label}`, async ({ browser }) => {
      setLanguage(PEOPLE.aung, 'en');
      const { context, page } = await pageAs(browser, aung, viewport);
      await page.goto('/me/clock');
      await expect(page.getByTestId('clock-in')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await page.goto('/me/attendance');
      await expect(page.getByTestId('my-attendance')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await context.close();
    });

    test(`/team/attendance/qr at ${label}`, async ({ browser }) => {
      setLanguage(PEOPLE.hnin, 'en');
      const { context, page } = await pageAs(browser, hnin, viewport);
      await page.goto('/team/attendance/qr?branch=B3');
      await expect(page.getByTestId('qr-code')).toBeVisible();
      expect(await violations(page)).toStrictEqual([]);
      await context.close();
    });
  }
});

test.describe('7.2 Branch QR at 1280 × 800 — regenerate, the replaced poster, no menu entry, revoke', () => {
  test('Ma Hnin regenerates B3’s code; Ko Aung’s old poster is replaced and his menu has no Branch QR', async ({
    browser,
  }) => {
    setLanguage(PEOPLE.hnin, 'en');
    const manager = await pageAs(browser, hnin, DESKTOP);
    await manager.page.goto('/team/attendance/qr?branch=B3');
    await expect(manager.page.getByTestId('qr-card')).toBeVisible();
    await expect(manager.page.getByTestId('qr-code')).toBeVisible();
    // Ma Hnin holds no `attendance_qr.delete`: no Revoke.
    await expect(manager.page.getByTestId('qr-revoke')).toHaveCount(0);
    const old = token;
    await manager.page.getByTestId('qr-regenerate').click();
    await manager.page.getByRole('alertdialog').getByRole('button').last().click();
    await expect.poll(async () => activeToken(hninApi)).not.toBe(old);
    token = (await activeToken(hninApi)) ?? '';
    await manager.context.close();

    setLanguage(PEOPLE.aung, 'en');
    const phone = await phoneAt(browser, AT_THE_DOOR);
    await phone.page.goto(`/clock?t=${old}`);
    await expect(phone.page.getByTestId('clock-refused')).toHaveAttribute(
      'data-code',
      'qr_revoked',
    );
    await phone.context.close();

    const barber = await pageAs(browser, aung, DESKTOP);
    await barber.page.goto('/more');
    await expect(barber.page.getByTestId('more')).toBeVisible();
    await expect(barber.page.getByTestId('more-team-attendance-qr')).toHaveCount(0);
    await barber.page.goto('/team/attendance/qr?branch=B3');
    await expect(barber.page.getByTestId('refused-page')).toBeVisible();
    await barber.context.close();
  });

  test('U Kyaw Zin revokes the code and it disappears', async ({ browser }) => {
    setLanguage(KYAW_ZIN, 'en');
    const { context, page } = await pageAs(browser, kyawZin, DESKTOP);
    await page.goto('/team/attendance/qr?branch=B3');
    await expect(page.getByTestId('qr-card')).toBeVisible();
    await page.getByTestId('qr-revoke').click();
    await page.getByRole('alertdialog').getByRole('button').last().click();
    await expect(page.getByTestId('qr-card')).toHaveCount(0);
    // The dialog fades out: axe reads the page only once it is gone.
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    expect(await activeToken(zinApi)).toBeNull();
    expect(await violations(page)).toStrictEqual([]);
    await context.close();
  });
});
