import { expect, recordPolicyViolations, test } from './fixtures.js';
import type { PolicyViolation } from './fixtures.js';
import { signInAs } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';

// add-realtime-gateway task 7.4 (part B3) — "The policy is unchanged": the staff page connects its socket under
// the content-security policy Caddy sends, in Chromium and in WebKit (platform-runtime spec "Caddy proxies the
// WebSocket upgrade on /rt*" · CG-SEC-12 · ADR-009 · ADR-008 action item 4). The file runs in both projects of
// playwright.config.ts; `connect-src` is `'self'` plus `CADDY_CSP_CONNECT` (the fake ingest origin of the e2e
// stack — e2e/README.md), nothing for the socket, because `'self'` covers `wss:` of the same host. The socket is
// seen from outside: the browser's own `websocket` event, which follows the connect. Code requests in this file:
// 1, verifies: 1 (≤ 8 each — e2e/README.md).

const INGEST = 'https://o0.ingest.sentry.io';

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code request, in each project (e2e/README.md).
  await restartApi(playwright);
});

test.describe('add-realtime-gateway · platform-runtime · The policy is unchanged', () => {
  test('Scenario: The staff page connects its socket under the unchanged policy', async ({
    browser,
    app,
  }, testInfo) => {
    const violations: PolicyViolation[] = [];
    const context = await signInAs(browser, app, 'aung@point.test');
    await recordPolicyViolations(context, violations);
    try {
      const page = await context.newPage();
      const opened = page.waitForEvent('websocket', {
        predicate: (socket) => new URL(socket.url()).pathname === '/rt/',
        timeout: 30_000,
      });
      const response = await page.goto('/today');
      // `connect-src` is as before this change: the page's own origin and the one configured origin.
      const header = response?.headers()['content-security-policy'] ?? '';
      expect(header, `${testInfo.project.name}: the policy header`).toContain(
        `connect-src 'self' ${INGEST};`,
      );
      await expect(page.getByTestId('today')).toBeVisible();
      await opened;
      // A socket the policy refused never opens, so the open one above is the proof; no violation either.
      expect(violations, `${testInfo.project.name}: securitypolicyviolation events`).toStrictEqual(
        [],
      );
    } finally {
      await context.close();
    }
  });
});
