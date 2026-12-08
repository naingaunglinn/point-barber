import { defaultServerConditions } from 'vite';
import { defineConfig } from 'vitest/config';

// API integration tests (`pnpm test:int`): the real Nest application on a real PostgreSQL 16 with
// the repository's migrations, connected as point_app (CG-TEST-04 · design D15). DATABASE_URL comes
// from the environment (CI job `integration`, or the developer's .env); the other variables are the
// local fixtures of the spec.

// Node's conditions, not Vite's: Vite adds `module`, which Node never reads, and @opentelemetry/api
// (a pg-boss peer) maps `module` to a build whose imports have no file extensions.
const conditions = ['source', ...defaultServerConditions.filter((name) => name !== 'module')];

export default defineConfig({
  resolve: { conditions },
  ssr: { resolve: { conditions } },
  test: {
    name: 'api-integration',
    include: ['test/**/*.int.test.ts'],
    environment: 'node',
    fileParallelism: false,
    // point_it_template, copied by the tests that need a fresh database (test/helpers/databases.ts).
    globalSetup: ['test/helpers/global-setup.ts'],
    testTimeout: 15_000,
    hookTimeout: 30_000,
    env: {
      SITE_ORIGIN: 'https://point.test',
      APP_ORIGIN: 'https://app.point.test',
      API_PORT: '3001',
      LOG_LEVEL: 'info',
      INTERNAL_SSR_KEY: 's'.repeat(16),
      INTERNAL_OPS_KEY: 'o'.repeat(16),
      INTERNAL_REVALIDATE_KEY: 'r'.repeat(16),
      WEB_INTERNAL_BASE: 'http://web.test:3000',
      APP_VERSION: '0.1.0',
      // add-foundation-auth-access — design D18. Test values only; SMTP_HOST is overridden by the
      // CI job `integration`, which runs a mailpit service (task 2.10).
      APP_ENV: 'test',
      OTP_HMAC_SECRET: 'h'.repeat(32),
      AUDIT_HASH_SECRET: 'a'.repeat(32),
      MAIL_PAYLOAD_KEY: Buffer.alloc(32, 7).toString('base64'),
      MAIL_TRANSPORT: 'mailpit',
      MAIL_FROM: 'Point Barbershop <no-reply@point.test>',
      SMTP_HOST: process.env.SMTP_HOST ?? 'localhost',
      GOOGLE_CLIENT_ID: 'point-test-client',
      GOOGLE_CLIENT_SECRET: 'point-test-secret',
      COMPANY_NAME_MM: 'ပွိုင့် ဘာဘာရှော့',
      COMPANY_NAME_EN: 'Point Barbershop',
      // No job workers or pg-boss maintenance in the test applications: sending still works, and the
      // tests that need workers switch them on (test/jobs.int.test.ts).
      JOBS_IN_API: 'false',
      // add-walkin-visit-checkout task 3.5 — the local minio of docker-compose.dev.yml and of the CI job
      // `integration`. test/storage.int.test.ts uses it; every test app also checks its bucket once at
      // start (development and test), so without MinIO each file waits a few seconds and warns.
      S3_ENDPOINT: process.env.S3_ENDPOINT ?? 'http://localhost:9000',
      S3_REGION: 'us-east-1',
      S3_BUCKET_APP: 'point-it',
      S3_ACCESS_KEY_ID: 'minio-dev',
      S3_SECRET_ACCESS_KEY: 'minio-dev-only',
      // add-public-booking-modal task 1.4: Cloudflare's published test secret (always passes); the tests replace the
      // verifier with a fake (design D8).
      TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
    },
  },
});
