import { defineConfig, devices } from '@playwright/test';

import { APP_ORIGIN, IS_CI, SITE_ORIGIN } from './hosts.js';

// End-to-end tests against a running Compose stack (design D15 · D18): job e2e, or a developer's
// `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d` + migrate. The two hosts are
// SITE_ORIGIN (public) and APP_ORIGIN (staff); fixtures.ts gives each spec a request context per host.
// One worker: edge.spec.ts stops and starts postgres, which every other test depends on.
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  // The catalogue specs need the catalogue build, not the stack: dev-ui/playwright.config.ts.
  testIgnore: ['dev-ui/**'],
  // The fixture people, reset before every run (global-setup.ts).
  globalSetup: './global-setup.ts',
  forbidOnly: IS_CI,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  reporter: IS_CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  metadata: { siteOrigin: SITE_ORIGIN, appOrigin: APP_ORIGIN },
  use: {
    baseURL: APP_ORIGIN,
    // Caddy's local certificate authority is not trusted in CI or on a fresh machine (D12).
    ignoreHTTPSErrors: true,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // WebKit runs the one spec that needs it: the staff page's socket under the content-security policy
    // (add-realtime-gateway task 7.4 · CG-SEC-12). Every other spec is Chromium only (add-staging-deploy 8.1).
    {
      name: 'webkit',
      testMatch: 'realtime-csp.spec.ts',
      use: { ...devices['Desktop Safari'] },
    },
  ],
});
