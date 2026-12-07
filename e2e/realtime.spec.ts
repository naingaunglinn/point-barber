import { randomUUID } from 'node:crypto';

import type { APIRequestContext, Page } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import { utcDateOf } from './helpers/utc-date.js';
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

// add-realtime-gateway tasks 7.1 – 7.3 (parts B2 / B3) — the page's socket end to end on the stack (ADR-008 ·
// API-RT-01 / 02 · AD-RT-01 · AD-TODAY-02 · D-AUTH-05 · D-ROLE-06 · CG-TEST-06). Ko Aung starts a walk-in visit on
// his phone and his laptop's Today shows it without a reload (MM and EN); the API container restarts while that
// Today is open and the page connects again and loads the list again; U Kyaw Zin signs Ko Min out of every device
// and Ko Min's open page goes to the login screen with the reason. The page's socket is seen from outside: the
// browser's own `websocket` event (the upgrade follows the connect, so an open WebSocket on `/rt/` is a connected
// page). Elements by test id or role, never by text. Code requests in this file: 2 (Ko Aung twice, with a restart
// between), and 2 more (Ko Min, U Kyaw Zin) for 7.3, verifies: the same (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const EMAIL = { aung: PEOPLE.aung, min: PEOPLE.min, kyawZin: 'kyawzin@point.test' } as const;
/** Spec: the laptop shows the visit within 1 second of the commit; the budget adds the refetch on a loaded runner. */
const SHOWN_WITHIN_MS = 3_000;

let phoneSession: Session;
let laptopSession: Session;
let phoneApi: APIRequestContext;

const walkIn = z.object({ items: z.array(z.object({ id: z.string() })) });

/** The page's socket: resolves when it opens a WebSocket to the gateway (set before the page is opened). */
function socketOpened(page: Page, timeout = 30_000): Promise<void> {
  return page
    .waitForEvent('websocket', {
      predicate: (socket) => new URL(socket.url()).pathname === '/rt/',
      timeout,
    })
    .then(() => undefined);
}

/** The "in progress" list of Today: there once a visit is open (an empty Today shows the empty state). */
const inProgress = (page: Page) => page.locator('section[aria-labelledby="today-in-progress"]');

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code requests (e2e/README.md).
  await restartApi(playwright);
  for (const email of Object.values(EMAIL)) setLanguage(email, 'en');
  phoneSession = await sessionOf(playwright, EMAIL.aung);
  // One code request per address per 60 seconds: the second session of Ko Aung needs a restart first.
  await restartApi(playwright);
  laptopSession = await sessionOf(playwright, EMAIL.aung);
  phoneApi = await apiAs(playwright, phoneSession);
});
test.beforeEach(async () => {
  walkinViolations.length = 0;
  await clearOpenVisits(phoneApi);
});
test.afterEach(async () => {
  try {
    expect(walkinViolations, 'securitypolicyviolation events').toStrictEqual([]);
  } finally {
    walkinViolations.length = 0;
    await clearOpenVisits(phoneApi);
  }
});
test.afterAll(async () => {
  await phoneApi.dispose();
});

test.describe('7.1 Ko Aung starts a walk-in on his phone and his laptop’s Today shows it without a reload', () => {
  for (const language of ['en', 'my'] as const) {
    test(language.toUpperCase(), async ({ browser }) => {
      setLanguage(EMAIL.aung, language);
      const laptop = await pageAs(browser, laptopSession, DESKTOP);
      const phone = await pageAs(browser, phoneSession, MOBILE);
      try {
        // The laptop's Today is open and its socket is connected: nothing is open yet.
        const laptopSocket = socketOpened(laptop.page);
        await laptop.page.goto('/today');
        await expect(laptop.page.getByTestId('today')).toBeVisible();
        await laptopSocket;
        await expect(inProgress(laptop.page)).toHaveCount(0);

        // The phone starts the visit: Walk-in, the first service chip, Start.
        await phone.page.goto('/visits/new');
        await phone.page.getByTestId('arrival-walk-in').click();
        await expect(phone.page.getByTestId('start-chips')).toBeVisible();
        await phone.page.getByTestId('start-chips').getByRole('button').first().click();
        const started = phone.page.waitForResponse(
          (res) => res.request().method() === 'POST' && /\/api\/v1\/visits$/.test(res.url()),
        );
        await phone.page.getByTestId('start-submit').click();
        expect((await started).status()).toBe(201);
        await expect(phone.page.getByTestId('visit-in-progress')).toBeVisible();

        // The laptop's list gains the visit with no reload and no action of the person.
        await expect(inProgress(laptop.page)).toBeVisible({ timeout: SHOWN_WITHIN_MS });
        const open = walkIn.parse(await (await phoneApi.get('/api/v1/me/visits?status=1')).json());
        expect(open.items).toHaveLength(1);
      } finally {
        await phone.context.close();
        await laptop.context.close();
      }
    });
  }
});

test.describe('7.2 The API restarts while Today is open — the page connects again and loads the list again', () => {
  test('Scenario: The API restarts — the client reconnects by its back-off and Today shows a visit started after it', async ({
    browser,
    playwright,
  }) => {
    test.setTimeout(150_000);
    setLanguage(EMAIL.aung, 'en');
    const laptop = await pageAs(browser, laptopSession, DESKTOP);
    try {
      const firstSocket = socketOpened(laptop.page);
      await laptop.page.goto('/today');
      await expect(laptop.page.getByTestId('today')).toBeVisible();
      await firstSocket;
      await expect(inProgress(laptop.page)).toHaveCount(0);

      // The API goes away and comes back; the page's socket is down in between and is opened again by the
      // client's own attempts (about 1 s, 2 s, 4 s … up to 30 s apart).
      // The restart takes some seconds and the client's attempts are up to 30 s apart: a generous wait.
      const secondSocket = socketOpened(laptop.page, 100_000);
      await restartApi(playwright);

      // A visit started once the API is up: its event may reach the page or not (the socket may still be
      // waiting for its next attempt), so what the test relies on is the list loaded again on reconnect.
      const branch = sql(`SELECT id FROM branches WHERE code = 'B3';`).trim();
      const service = sql(
        `SELECT s.id FROM services s WHERE s.pricing_mode = 1 AND s.archived_at IS NULL ORDER BY s.sort_order, s.id LIMIT 1;`,
      ).trim();
      const created = await phoneApi.post('/api/v1/visits', {
        headers: { ...APP_HEADERS, 'Idempotency-Key': randomUUID() },
        data: { branch_id: branch, items: [{ service_id: service }] },
      });
      expect(created.status()).toBe(201);

      await secondSocket;
      await expect(inProgress(laptop.page)).toBeVisible({ timeout: 30_000 });
    } finally {
      await laptop.context.close();
    }
  });
});

test.describe('7.3 Signed out from another device', () => {
  // `POST /v1/employees/{id}/sessions/revoke-all` (P1.EMP.16, add-employee-management PR 14, #271) ends every
  // session of the person and sends `session.revoked`; no device-list screen exists yet, so the case calls the
  // endpoint the screen will call.
  test('Scenario: U Kyaw Zin signs Ko Min out of every device — his open page goes to the login screen with the reason', async ({
    browser,
    playwright,
  }) => {
    const adminApi = await apiAs(playwright, await sessionOf(playwright, EMAIL.kyawZin));
    const min = await pageAs(browser, await sessionOf(playwright, EMAIL.min), DESKTOP);
    try {
      const opened = socketOpened(min.page);
      await min.page.goto('/today');
      await expect(min.page.getByTestId('today')).toBeVisible();
      await opened;

      const minId = sql(`SELECT id FROM employees WHERE employee_code = 'E005';`).trim();
      const revoked = await adminApi.post(`/api/v1/employees/${minId}/sessions/revoke-all`, {
        headers: APP_HEADERS,
        data: {},
      });
      expect(revoked.status()).toBe(204);

      // The page is idle: it is the `session.revoked` event, not a failed request, that sends it away.
      await expect(min.page).toHaveURL(/\/login\?reason=3/, { timeout: 10_000 });
      await expect(min.page.getByTestId('login-reason')).toBeVisible();
    } finally {
      await min.context.close();
      await adminApi.dispose();
    }
  });
});

test.describe('7.3 A role change reaches the open app', () => {
  // The producer on `main` is P1.EMP.07 / 08 (branch assignment and its end), which publishes
  // `session.updated { reason: 'scope_changed' }` to the person (add-employee-management PR 13). The assignment
  // starts on a day far ahead (2028 and later), so it changes nothing Ko Aung can do today, and it ends the same day in the
  // cleanup; the day moves on with the clock so a stack that has run before has no overlapping row.
  test('Scenario: An admin changes Ko Aung’s branches — his open Today asks GET /v1/me once, with no reload', async ({
    browser,
    playwright,
  }) => {
    // One code request per address per 60 seconds: U Kyaw Zin signed in for the revoke case just before, so the
    // limiter is emptied first (e2e/README.md).
    await restartApi(playwright);
    const adminApi = await apiAs(playwright, await sessionOf(playwright, EMAIL.kyawZin));
    const aung = await pageAs(browser, laptopSession, DESKTOP);
    const meCalls: string[] = [];
    aung.page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === '/api/v1/me') {
        meCalls.push(request.url());
      }
    });
    const day = utcDateOf(
      new Date(Date.UTC(2028, 0, 1 + (Math.floor(Date.now() / 60_000) % 3_000))),
    );
    let assignmentId: string | undefined;
    const employeeId = sql(`SELECT id FROM employees WHERE employee_code = 'E004';`).trim();
    try {
      const opened = socketOpened(aung.page);
      await aung.page.goto('/today');
      await expect(aung.page.getByTestId('today')).toBeVisible();
      await opened;
      // Marks this document: a reload or a navigation would lose it.
      await aung.page.evaluate('window.__openDocument = true');
      const before = meCalls.length;

      const assigned = await adminApi.post(`/api/v1/employees/${employeeId}/branches`, {
        headers: APP_HEADERS,
        data: {
          branch_id: sql(`SELECT id FROM branches WHERE code = 'B1';`).trim(),
          effective_from: day,
        },
      });
      expect(assigned.status()).toBe(201);
      assignmentId = z.object({ id: z.string() }).parse(await assigned.json()).id;

      await expect.poll(() => meCalls.length - before, { timeout: 10_000 }).toBeGreaterThan(0);
      expect(meCalls.length - before).toBe(1);
      expect(await aung.page.evaluate('window.__openDocument')).toBe(true);
    } finally {
      if (assignmentId !== undefined) {
        const ended = await adminApi.post(
          `/api/v1/employees/${employeeId}/branches/${assignmentId}/end`,
          { headers: APP_HEADERS, data: { effective_to: day } },
        );
        expect(ended.status()).toBe(200);
      }
      await aung.context.close();
      await adminApi.dispose();
    }
  });
});
