import { expect, recordPolicyViolations, test } from './fixtures.js';
import { type PolicyViolation } from './fixtures.js';
import { APP_ORIGIN } from './hosts.js';
import { APP_HEADERS, signInAs } from './helpers/sign-in.js';
import { restartApi } from './helpers/stack.js';

// add-realtime-gateway task 4.4 — Caddy proxies the WebSocket upgrade on `/rt*` of the staff host and does not
// reach the gateway from the public host (ADR-009 · ADR-008 action item 4). Code requests in this file: 1,
// verifies: 1 (≤ 8 each — e2e/README.md).
//
// The test event is the one the API sends for real: Ko Aung signs out, and `session.revoked` reaches his open
// socket through Caddy before the close. The frames are Engine.IO / Socket.IO packets read in the browser, so
// the page's own Origin and cookie are what the gateway sees; the e2e workspace is compiled without the DOM
// library, so the page code is a string.
const OPEN_SOCKET = `
  new Promise((resolve) => {
    const frames = [];
    const socket = new WebSocket('wss://' + location.host + '/rt/?EIO=4&transport=websocket');
    window.__frames = frames;
    socket.onmessage = (message) => {
      frames.push(String(message.data));
      if (String(message.data).startsWith('0{')) socket.send('40{"client":"point-app"}');
      if (String(message.data).startsWith('40{')) resolve('connected');
    };
    socket.onclose = () => { frames.push('closed'); };
    socket.onerror = () => resolve('error');
  })
`;

test.describe('add-realtime-gateway · platform-runtime · Caddy proxies the WebSocket upgrade on /rt*', () => {
  test.beforeAll(async ({ playwright }) => {
    // Empties the per-IP code-sign-in limiter before this file's code request (e2e/README.md).
    await restartApi(playwright);
  });

  test('Scenario: A WebSocket through Caddy receives a test event', async ({ browser, app }) => {
    const violations: PolicyViolation[] = [];
    const context = await signInAs(browser, app, 'aung@point.test');
    await recordPolicyViolations(context, violations);
    const page = await context.newPage();
    // A document with no app code: the staff page opens its own socket and, on `session.revoked`, goes to the
    // sign-in page, which would destroy the execution context this spec reads its frames from.
    await page.goto('/api/v1/health');
    expect(await page.evaluate(OPEN_SOCKET)).toBe('connected');
    const out = await context.request.post('/api/v1/auth/logout', { headers: APP_HEADERS });
    expect(out.status()).toBe(204);
    await expect
      .poll(async () => page.evaluate<string[]>('window.__frames'), { timeout: 5000 })
      .toContainEqual(expect.stringMatching(/^42\["session\.revoked",/));
    expect(violations).toStrictEqual([]);
    await context.close();
  });

  test('Scenario: The public host does not reach the gateway', async ({ site }) => {
    const res = await site.get('/rt/?EIO=4&transport=polling');
    expect(res.headers()).not.toHaveProperty('x-request-id');
    expect(await res.text()).not.toMatch(/"sid"/);
  });

  test('Scenario: The staff host answers a handshake without the cookie as a problem from the API', async ({
    app,
  }) => {
    const res = await app.get('/rt/?EIO=4&transport=polling', { headers: { Origin: APP_ORIGIN } });
    expect(res.status()).toBe(401);
    expect(res.headers()['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.headers()).toHaveProperty('x-request-id');
  });
});
