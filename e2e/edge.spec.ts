import { execSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, test } from './fixtures.js';
import { gotoAfterNetworkChange } from './helpers/goto.js';
import { looseObject, parseJsonText, readJson } from './helpers/json.js';
import { rawRequest } from './helpers/raw-request.js';
import { withServiceEnv } from './helpers/stack.js';
import { APP_ORIGIN, BUCKET_ORIGIN, COMPOSE, SITE_HOST, SITE_ORIGIN } from './hosts.js';

// The edge and the built stack (design D12 · D18): Playwright's request API through Caddy, and raw
// request lines where an HTTP client would clean the path. Part 1 and the hardening and
// configuration checks are Dev 2's (tasks 8.3, 8.5, 8.6, 8.7); part 2 is Dev 1's (task 8.4).
//
// An edge 404 has an empty body and no X-Request-Id; an API 404 is problem JSON with the header —
// that difference shows whether a request reached NestJS.

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const compose = (args: string): string =>
  execSync(`${COMPOSE} ${args}`, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // `caddy logs --tail 2000` of a busy suite is several MB (the default 1 MB made spawnSync fail with ENOBUFS).
    maxBuffer: 64 * 1024 * 1024,
  });

interface Answer {
  status(): number;
  headers(): Record<string, string>;
  text(): Promise<string>;
}

async function expectEdge404(res: Answer): Promise<void> {
  expect(res.status()).toBe(404);
  expect(await res.text()).toBe('');
  expect(res.headers()).not.toHaveProperty('x-request-id');
  expect(res.headers()).not.toHaveProperty('set-cookie');
}

async function expectApi404(res: Answer): Promise<void> {
  expect(res.status()).toBe(404);
  expect(res.headers()['content-type']).toMatch(/^application\/problem\+json/);
  expect(res.headers()).toHaveProperty('x-request-id');
  expect(JSON.parse(await res.text())).toMatchObject({ code: 'not_found', status: 404 });
}

// ── Part 1 (task 8.3) ────────────────────────────────────────────────────────────────────────────

test.describe("add-repo-scaffold · platform-runtime · API is served under /api/v1 on the web app's own origin", () => {
  test('Scenario: Staff host serves the API under /api/v1', async ({ app }) => {
    const res = await app.get('/api/v1/health');
    expect(res.status()).toBe(200);
    expect(res.headers()).toHaveProperty('x-request-id');
  });

  // As add-foundation-auth-access modifies it (task 7.2): without a session the web app sends the
  // browser to the login screen; with one it answers its not-found page. Neither reaches NestJS.
  test('Scenario: A path without the /api prefix is not the API', async ({ app }) => {
    const res = await app.get('/v1/health', { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()['location']).toBe(`${APP_ORIGIN}/login?return_to=%2Fv1%2Fhealth`);
    expect(res.headers()).not.toHaveProperty('x-request-id');
  });

  test('Scenario: A path without the /api prefix is not the API — signed in', async ({ app }) => {
    // The web app tests only that the cookie is there; the API is never asked.
    const res = await app.get('/v1/health', { headers: { cookie: 'point_session=present' } });
    expect(res.status()).toBe(404);
    expect(res.headers()).not.toHaveProperty('x-request-id');
    expect(res.headers()['content-type']).toMatch(/^text\/html/);
  });
});

test.describe('add-repo-scaffold · platform-runtime · Public host forwards only the public, health and status paths', () => {
  test('Scenario: Health and status are reachable on the public host', async ({ site }) => {
    for (const path of ['/api/v1/health', '/api/v1/system/status']) {
      const res = await site.get(path);
      expect(res.status(), path).toBe(200);
      expect(res.headers(), path).toHaveProperty('x-request-id');
    }
  });

  test('Scenario: The public API prefix is forwarded', async ({ site }) => {
    // /api/v1/public/site is a real route now (add-public-website-pages), so the probe is a path the API does not have.
    await expectApi404(await site.get('/api/v1/public/no-such-route'));
  });

  test('Scenario: A staff login path is refused at the edge', async ({ site }) => {
    await expectEdge404(
      await site.post('/api/v1/auth/otp/request', { data: { email: 'aung@point.test' } }),
    );
  });

  test('Scenario: A look-alike of an allowed path is refused', async ({ site }) => {
    await expectEdge404(await site.get('/api/v1/healthz'));
  });

  // Task 8.5. Caddy matches on the normalised path, so the encoded form needs no extra rule (D12).
  test('Scenario: A dot-segment path does not slip through the allow list', async () => {
    for (const path of [
      '/api/v1/public/../auth/otp/request',
      '/api/v1/public/%2e%2e/auth/otp/request',
    ]) {
      const res = await rawRequest({ host: SITE_HOST, path });
      expect(res.status, path).toBe(404);
      expect(res.body, path).toBe('');
      expect(res.headers, path).not.toHaveProperty('x-request-id');
      expect(res.headers, path).not.toHaveProperty('set-cookie');
    }
  });
});

test.describe('add-repo-scaffold · platform-runtime · Internal paths are unreachable from outside', () => {
  test('Scenario: Internal API on the staff host with a key header', async ({ app }) => {
    await expectEdge404(
      await app.post('/api/v1/internal/backup-runs', { headers: { 'X-Internal-Key': 'anything' } }),
    );
  });

  test('Scenario: Internal API on the public host', async ({ site }) => {
    await expectEdge404(
      await site.get('/api/v1/internal/backup-runs/0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70'),
    );
  });

  test("Scenario: The web app's internal hook path on both hosts", async ({ site, app }) => {
    await expectEdge404(await site.post('/internal/revalidate'));
    await expectEdge404(await app.post('/internal/revalidate'));
  });
});

// ── Hardening (task 8.5) ─────────────────────────────────────────────────────────────────────────

test.describe('add-repo-scaffold · platform-runtime · An unknown route answers 404 not_found', () => {
  test('Scenario: Test fixture routes are not in the shipped build', async ({ app }) => {
    await expectApi404(await app.get('/api/v1/_fixtures/boom'));
  });
});

test.describe('edge: client address (design D5 / D12)', () => {
  test('a client-sent X-Forwarded-For is not the client_ip the API logs', async ({ app }) => {
    const requestId = randomUUID();
    const res = await app.get('/api/v1/health', {
      headers: { 'X-Forwarded-For': '203.0.113.9', 'X-Request-Id': requestId },
    });
    expect(res.headers()['x-request-id']).toBe(requestId);

    let line: Record<string, unknown> | undefined;
    await expect
      .poll(() => {
        const logs = compose('logs --no-color --no-log-prefix api');
        const found = logs
          .split('\n')
          .find((l) => l.includes(requestId) && l.includes('"client_ip"'));
        line =
          found === undefined
            ? undefined
            : parseJsonText(looseObject, found.slice(found.indexOf('{')));
        return line !== undefined;
      })
      .toBe(true);
    expect(line?.client_ip).toBeTruthy();
    expect(line?.client_ip).not.toBe('203.0.113.9');
  });
});

// ── The branch QR token (add-attendance-clock task 2.4 · P5-RULE-17 · CG-OBS-03) ────────────────────

test.describe('add-attendance-clock · attendance · An attendance QR token never reaches a log', () => {
  test('Scenario: Opening the poster address — neither the URI nor the Referer of the Caddy line keeps the token', async ({
    app,
  }) => {
    const requestId = randomUUID();
    const token = randomBytes(32).toString('base64url');
    await app.get(`/clock?t=${token}`, {
      headers: { 'X-Request-Id': requestId, Referer: `${APP_ORIGIN}/clock?t=${token}` },
    });

    let line = '';
    await expect
      .poll(() => {
        line =
          compose('logs --no-color --no-log-prefix --since 2m --tail 400 caddy')
            .split('\n')
            .find((entry) => entry.includes(requestId)) ?? '';
        return line !== '';
      })
      .toBe(true);
    expect(line).toContain('"uri":"/clock"');
    // add-public-booking-modal design D10: the Referer is no longer logged at all, cut or not.
    expect(line).not.toContain('"Referer"');
    expect(line).not.toContain(token);
  });
});

// ── The booking manage token (add-public-booking-modal task 2.4 · P3-RULE-10 · CG-OBS-03 · design D10) ──────────

/** The Caddy lines (access and error) of the last two minutes that carry this request id. */
const caddyLines = (requestId: string): string[] =>
  compose('logs --no-color --no-log-prefix --since 2m --tail 2000 caddy')
    .split('\n')
    .filter((entry) => entry.includes(requestId));

test.describe('add-public-booking-modal · booking · The manage token never reaches a log', () => {
  const token = randomBytes(32).toString('base64url');

  /** Sends the path as written (a client would clean `%0A`) and returns the Caddy lines of its request id. */
  const sent = async (path: string, headers: Record<string, string> = {}): Promise<string> => {
    const requestId = randomUUID();
    await rawRequest({
      host: SITE_HOST,
      path,
      headers: {
        'X-Request-Id': requestId,
        Referer: `${SITE_ORIGIN}/my/booking/${token}`,
        'Next-Url': `/my/booking/${token}`,
        ...headers,
      },
    });
    let lines: string[] = [];
    await expect
      .poll(() => {
        lines = caddyLines(requestId);
        return lines.length;
      })
      .toBeGreaterThan(0);
    return lines.join('\n');
  };

  test('Scenario: The Caddy access log — the page and the API call show `***`, and no Referer', async () => {
    const page = await sent(`/my/booking/${token}?new=1`);
    expect(page).toContain('"uri":"/my/booking/***"');
    const api = await sent(`/api/v1/public/bookings/${token}`);
    expect(api).toContain('"uri":"/api/v1/public/bookings/***"');
    for (const line of [page, api]) {
      expect(line).not.toContain(token);
      expect(line).not.toContain('"Referer"');
      expect(line).not.toContain('"Next-Url"');
      expect(line).not.toContain('"Next-Router-State-Tree"');
    }
  });

  test('Scenario: A link pasted with a trailing character — the whole segment goes', async () => {
    for (const [path, uri] of [
      [`/my/booking/${token}.`, '/my/booking/***'],
      [`/my/booking/${token}%0A`, '/my/booking/***'],
      [`/api/v1/public/bookings/${token})`, '/api/v1/public/bookings/***'],
    ] as const) {
      const line = await sent(path);
      expect(line).toContain(`"uri":"${uri}"`);
      expect(line).not.toContain(token);
    }
  });

  test('Scenario: The bare /booking/<token> redirect — no Location line and no token', async () => {
    const line = await sent(`/booking/${token}`);
    expect(line).toContain('"uri":"/booking/***"');
    expect(line).not.toContain(token);
    expect(line).not.toContain('"Location"');
  });

  test('Scenario: The options path carries no token and is logged as it is', async () => {
    const line = await sent('/api/v1/public/booking/options?branch=B3');
    expect(line).toContain('"uri":"/api/v1/public/booking/options"');
  });

  test('Scenario: The booking page sends no Referer, and the site host lets Turnstile load', async ({
    site,
    app,
  }) => {
    const page = await site.get(`/my/booking/${token}`, { maxRedirects: 0 });
    expect(page.headers()['referrer-policy']).toBe('no-referrer');
    const policy = page.headers()['content-security-policy'] ?? '';
    expect(policy).toContain("script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com");
    expect(policy).toContain('frame-src https://challenges.cloudflare.com');
    const info = await site.get('/en', { maxRedirects: 0 });
    expect(info.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');
    const staff = await app.get('/login', { maxRedirects: 0 });
    expect(staff.headers()['content-security-policy'] ?? '').not.toContain('challenges.cloudflare');
  });

  test('Scenario: The web upstream is down — Caddy’s error line names no token', async ({
    playwright,
  }) => {
    test.setTimeout(180_000);
    compose('stop web');
    try {
      const line = await sent(`/my/booking/${token}`);
      expect(line).toContain('/my/booking/***');
      expect(line).not.toContain(token);
    } finally {
      compose('start web');
    }
    const context = await playwright.request.newContext({ ignoreHTTPSErrors: true });
    try {
      await expect
        .poll(async () => (await context.get(`${APP_ORIGIN}/login`)).status(), { timeout: 90_000 })
        .toBe(200);
    } finally {
      await context.dispose();
    }
  });
});

// ── Database stopped (task 8.6) ──────────────────────────────────────────────────────────────────

test.describe('add-repo-scaffold · platform-runtime · Health endpoint is a details-free liveness probe', () => {
  test('Scenario: Database stopped', async ({ app }) => {
    test.setTimeout(180_000);
    const health = async (): Promise<Record<string, unknown>> => {
      const res = await app.get('/api/v1/health');
      expect(res.status()).toBe(200);
      return readJson(looseObject, res);
    };

    compose('stop postgres');
    try {
      await expect.poll(async () => (await health()).status, { timeout: 30_000 }).toBe('degraded');
      const body = await health();
      expect(Object.keys(body).sort()).toStrictEqual(['status', 'time']);
      expect(JSON.stringify(body)).not.toMatch(/postgres|ECONN|error|backup|job/i);
    } finally {
      compose('start postgres');
    }
    await expect.poll(async () => (await health()).status, { timeout: 90_000 }).toBe('ok');
  });
});

// ── Configured here, specified later (task 8.7 · D12) ────────────────────────────────────────────

test.describe('edge: configuration whose requirement arrives with a later change (D12)', () => {
  // add-attachments-upload. The body is JSON, which the API reads: an upstream that answers before
  // reading the body would race the edge's 413 (PR #6 review).
  test('a 12 MB body to the staff host is refused by the edge with 413', async ({ app }) => {
    const body = `{"x":"${'a'.repeat(12 * 1024 * 1024)}"}`;
    const res = await app.post('/api/v1/health', {
      headers: { 'Content-Type': 'application/json' },
      data: Buffer.from(body),
    });
    expect(res.status()).toBe(413);
    expect(res.headers()).not.toHaveProperty('x-request-id');
  });

  // add-realtime-gateway: /rt* reaches the gateway, which refuses a plain request (no Origin: 403 csrf) with a problem.
  // Engine.IO matches `/rt/`, not `/rt` (the bare path falls through to Express), so the probe is the polling handshake URL.
  test('https://app.point.test/rt/ reaches the API', async ({ app }) => {
    const res = await app.get('/rt/?EIO=4&transport=polling');
    expect(res.status()).toBe(403);
    expect(res.headers()['content-type']).toMatch(/^application\/problem\+json/);
    expect(res.headers()).toHaveProperty('x-request-id');
  });

  // The dev override's read-only alias of the staff host.
  test('GET http://localhost:3000/api/v1/health answers 200 in the dev override', async ({
    playwright,
  }) => {
    const context = await playwright.request.newContext();
    try {
      const res = await context.get('http://localhost:3000/api/v1/health');
      expect(res.status()).toBe(200);
      expect(await res.json()).toMatchObject({ status: 'ok' });
    } finally {
      await context.dispose();
    }
  });
});

// ── Part 2 (task 8.4, Dev 1) ─────────────────────────────────────────────────────────────────────

// A tree is reached only through its own host's rewrite, and a host the edge does not serve gets
// nothing from the web app either (design D11).
test.describe('add-repo-scaffold · platform-runtime · The Host header selects the route tree', () => {
  test('Scenario: The staff tree cannot be opened through the public host', async ({ page }) => {
    const res = await gotoAfterNetworkChange(page, `${SITE_ORIGIN}/staff`);
    expect(res?.status()).toBe(404);
    await expect(page.locator('[data-testid="login-email"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="today"]')).toHaveCount(0);
  });

  test('Scenario: The site tree cannot be opened through the staff host', async ({ page }) => {
    const res = await gotoAfterNetworkChange(page, `${APP_ORIGIN}/site`);
    expect(res?.status()).toBe(404);
    await expect(page.locator('[data-testid="site-home"]')).toHaveCount(0);
  });

  test("Scenario: A tree's own folder name is not a public path", async ({ page }) => {
    for (const url of [`${SITE_ORIGIN}/site`, `${APP_ORIGIN}/staff/today`]) {
      const res = await gotoAfterNetworkChange(page, url);
      expect(res?.status(), url).toBe(404);
    }
  });

  // The edge answers only the two hosts, so an unknown Host can reach the web app only from inside
  // the Compose network. The api container is on that network and has Node.
  test('Scenario: An unknown host gets nothing', () => {
    const request = [
      "require('node:http')",
      ".get({ host: 'web', port: 3000, path: '/', headers: { host: 'evil.test' } }, (r) => {",
      ' console.log(r.statusCode); r.resume(); })',
      ".on('error', (e) => { console.error(e.message); process.exit(1); })",
    ].join('');
    expect(compose(`exec -T api node -e "${request}"`).trim()).toBe('404');
  });
});

// ── add-staging-deploy task 5.1 ──────────────────────────────────────────────────────────────────
// The e2e stack runs with CADDY_CSP_CONNECT=https://o0.ingest.sentry.io (the fake ingest origin of
// design D10's test — e2e/README.md); the empty case recreates Caddy without it.

const INGEST = 'https://o0.ingest.sentry.io';
// The staff host's policy: the bucket origin (add-attachments-upload task 7.4) is in img-src and connect-src.
const policy = (connect: string) =>
  `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${BUCKET_ORIGIN}; font-src 'self'; connect-src ${connect}; worker-src 'self'; manifest-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`;

/** The policy's directives: name → sources. */
const directives = (header: string): Record<string, string[]> =>
  Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name !== undefined && name !== '')
      .map(([name = '', ...sources]): [string, string[]] => [name, sources]),
  );

test.describe('add-staging-deploy · platform-runtime · Both hosts send the content-security policy', () => {
  test('Scenario: Staff host with error reporting configured', async ({ app }) => {
    const res = await app.get('/login');
    expect(res.status()).toBe(200);
    expect(res.headers()['content-security-policy']).toBe(
      policy(`'self' ${INGEST} ${BUCKET_ORIGIN}`),
    );
  });

  test('Scenario: Public host carries the same policy', async ({ site, app }) => {
    const staff = (await app.get('/login')).headers()['content-security-policy'];
    const res = await site.get('/');
    expect(res.status()).toBe(200);
    // The same policy, plus Cloudflare's Turnstile script and frame for the booking form (add-public-booking-modal
    // design D12): only the site host carries them. And minus the bucket origin (add-attachments-upload task 7.4):
    // website images come through /api/v1/public/media, so the public host never loads from the bucket.
    const turnstile = 'https://challenges.cloudflare.com';
    expect(res.headers()['content-security-policy']).toBe(
      staff
        ?.replace(
          "script-src 'self' 'unsafe-inline';",
          `script-src 'self' 'unsafe-inline' ${turnstile}; frame-src ${turnstile};`,
        )
        .replaceAll(` ${BUCKET_ORIGIN}`, ''),
    );
    expect(res.headers()['content-security-policy']).not.toContain(BUCKET_ORIGIN);
    // An API answer through the edge carries it too.
    expect((await app.get('/api/v1/health')).headers()['content-security-policy']).toBe(staff);
  });

  test('Scenario: No ingest origin configured', async ({ playwright }) => {
    await withServiceEnv(
      playwright,
      'caddy',
      { CADDY_CSP_CONNECT: '' },
      `${APP_ORIGIN}/api/v1/health`,
      async () => {
        const fresh = await playwright.request.newContext({
          baseURL: APP_ORIGIN,
          ignoreHTTPSErrors: true,
        });
        const header = (await fresh.get('/api/v1/health')).headers()['content-security-policy'];
        await fresh.dispose();
        expect(header).toBeDefined();
        expect(directives(header ?? '')['connect-src']).toStrictEqual(["'self'", BUCKET_ORIGIN]);
        expect(header).not.toContain('sentry');
      },
    );
  });
});
