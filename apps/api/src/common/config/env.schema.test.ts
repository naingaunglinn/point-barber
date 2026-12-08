import { describe, expect, it } from 'vitest';

import { parseApiEnv } from './env.schema.js';

const key32 = Buffer.alloc(32, 7).toString('base64');
const valid = {
  DATABASE_URL: 'postgresql://point_app:pw@localhost:5432/point',
  SITE_ORIGIN: 'https://point.test',
  APP_ORIGIN: 'https://app.point.test',
  API_PORT: '3001',
  LOG_LEVEL: 'info',
  INTERNAL_SSR_KEY: 's'.repeat(16),
  INTERNAL_OPS_KEY: 'o'.repeat(16),
  INTERNAL_REVALIDATE_KEY: 'r'.repeat(16),
  WEB_INTERNAL_BASE: 'http://web:3000',
  // add-foundation-auth-access — design D18.
  APP_ENV: 'development',
  OTP_HMAC_SECRET: 'h'.repeat(32),
  AUDIT_HASH_SECRET: 'a'.repeat(32),
  MAIL_PAYLOAD_KEY: key32,
  MAIL_TRANSPORT: 'mailpit',
  MAIL_FROM: 'Point Barbershop <no-reply@point.test>',
  SMTP_HOST: 'mailpit',
  GOOGLE_CLIENT_ID: 'client-id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'google-secret',
  COMPANY_NAME_MM: 'ပွိုင့် ဘာဘာရှော့',
  // add-walkin-visit-checkout — the bucket (ADR-014 · task 3.5).
  S3_ENDPOINT: 'http://localhost:9000',
  S3_REGION: 'us-east-1',
  S3_BUCKET_APP: 'point-app',
  S3_ACCESS_KEY_ID: 'minio-dev',
  S3_SECRET_ACCESS_KEY: 'minio-dev-only',
  // add-public-booking-modal task 1.4 — Cloudflare's published test secret (always passes).
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
};

// Not one of Cloudflare's published test secrets (add-public-booking-modal task 1.4).
const REAL_TURNSTILE_SECRET = '0x4AAAAAAAreal-secret-of-the-site-0000';

function messageOf(raw: Record<string, string | undefined>): string {
  try {
    parseApiEnv(raw);
  } catch (error) {
    return (error as Error).message;
  }
  return '';
}

// API-SHAPE-02 · CG-SEC-05 · design D5 / D9 — the API reads its environment once, through this schema.
describe('API environment schema', () => {
  it('reads a complete environment', () => {
    expect(parseApiEnv(valid)).toMatchObject({ API_PORT: 3001, SITE_ORIGIN: 'https://point.test' });
  });

  it('stops the start when DATABASE_URL is missing, naming it', () => {
    const rest: Record<string, string> = { ...valid };
    delete rest.DATABASE_URL;
    expect(() => parseApiEnv(rest)).toThrow(/DATABASE_URL is required/);
  });

  // add-public-website-pages task 3.1 — ADR-009: the revalidate key is its own secret.
  it('stops the start when INTERNAL_REVALIDATE_KEY is missing or shorter than 16 characters', () => {
    expect(() => parseApiEnv({ ...valid, INTERNAL_REVALIDATE_KEY: undefined })).toThrow(
      /INTERNAL_REVALIDATE_KEY is required/,
    );
    expect(() => parseApiEnv({ ...valid, INTERNAL_REVALIDATE_KEY: 'r'.repeat(15) })).toThrow(
      /INTERNAL_REVALIDATE_KEY must be at least 16 characters/,
    );
  });

  it('stops the start when INTERNAL_REVALIDATE_KEY equals INTERNAL_SSR_KEY or INTERNAL_OPS_KEY', () => {
    expect(() =>
      parseApiEnv({ ...valid, INTERNAL_REVALIDATE_KEY: valid.INTERNAL_SSR_KEY }),
    ).toThrow(/INTERNAL_REVALIDATE_KEY and INTERNAL_SSR_KEY must be different/);
    expect(() =>
      parseApiEnv({ ...valid, INTERNAL_REVALIDATE_KEY: valid.INTERNAL_OPS_KEY }),
    ).toThrow(/INTERNAL_REVALIDATE_KEY and INTERNAL_OPS_KEY must be different/);
  });

  it('stops the start without WEB_INTERNAL_BASE', () => {
    expect(() => parseApiEnv({ ...valid, WEB_INTERNAL_BASE: undefined })).toThrow(
      /WEB_INTERNAL_BASE is required/,
    );
  });

  it('stops the start when INTERNAL_SSR_KEY equals INTERNAL_OPS_KEY', () => {
    expect(() => parseApiEnv({ ...valid, INTERNAL_OPS_KEY: valid.INTERNAL_SSR_KEY })).toThrow(
      /INTERNAL_SSR_KEY and INTERNAL_OPS_KEY must be different/,
    );
  });

  // A failed URL check stops the origin refinement, so the variable gets one message (PR #5 review).
  it.each(['SITE_ORIGIN', 'APP_ORIGIN'])(
    'gives one message when %s is not a URL at all',
    (name) => {
      expect(() => parseApiEnv({ ...valid, [name]: 'point.test' })).toThrow(
        new Error(`Invalid API environment: ${name} Invalid URL`),
      );
    },
  );

  it('defaults APP_VERSION to 0.0.0-dev when it is not set', () => {
    expect(parseApiEnv(valid).APP_VERSION).toBe('0.0.0-dev');
    expect(parseApiEnv({ ...valid, APP_VERSION: '' }).APP_VERSION).toBe('0.0.0-dev');
    expect(parseApiEnv({ ...valid, APP_VERSION: '0.1.0' }).APP_VERSION).toBe('0.1.0');
  });

  it('names every failing variable in one error and never prints a value', () => {
    const message = messageOf({ ...valid, SITE_ORIGIN: 'not a url', API_PORT: 'abc' });
    expect(message).toMatch(/SITE_ORIGIN/);
    expect(message).toMatch(/API_PORT/);
    expect(message).not.toMatch(/ssr-key|ops-key|point_app:pw/);
  });
});

// add-foundation-auth-access task 1.7 — the 18 variables of design D18 and their start-up checks
// (API-AUTH-01 · ADR-005 action item 2 · ADR-007 · ADR-002).
describe('API environment schema · sign-in, mail, jobs (design D18)', () => {
  it('reads the variables with their defaults', () => {
    expect(parseApiEnv(valid)).toMatchObject({
      APP_ENV: 'development',
      SESSION_COOKIE_SECURE: true,
      MAIL_TRANSPORT: 'mailpit',
      SMTP_HOST: 'mailpit',
      SMTP_PORT: 1025,
      MAIL_ALLOW_REAL: false,
      GOOGLE_ISSUER: 'https://accounts.google.com',
      TRUSTED_PROXY_HOPS: 1,
      COMPANY_NAME_MM: 'ပွိုင့် ဘာဘာရှော့',
      JOBS_IN_API: true,
    });
    expect(parseApiEnv(valid).COMPANY_NAME_EN).toBeUndefined();
  });

  it('reads JOBS_IN_API=false and SESSION_COOKIE_SECURE=false in development', () => {
    expect(
      parseApiEnv({ ...valid, JOBS_IN_API: 'false', SESSION_COOKIE_SECURE: 'false' }),
    ).toMatchObject({ JOBS_IN_API: false, SESSION_COOKIE_SECURE: false });
  });

  it.each([
    'APP_ENV',
    'OTP_HMAC_SECRET',
    'AUDIT_HASH_SECRET',
    'MAIL_PAYLOAD_KEY',
    'MAIL_TRANSPORT',
  ])('stops the start when %s is missing', (name) => {
    expect(messageOf({ ...valid, [name]: undefined })).toMatch(new RegExp(`${name} is required`));
  });

  it('refuses an unknown APP_ENV', () => {
    expect(messageOf({ ...valid, APP_ENV: 'prod' })).toMatch(/APP_ENV/);
  });

  it.each(['OTP_HMAC_SECRET', 'AUDIT_HASH_SECRET'])(
    'refuses %s shorter than 32 bytes and never prints it',
    (name) => {
      const message = messageOf({
        ...valid,
        [name]: 'short-secret-31-bytes-xxxxxxxxxx'.slice(0, 31),
      });
      expect(message).toMatch(new RegExp(`${name} must be at least 32 bytes`));
      expect(message).not.toMatch(/short-secret/);
    },
  );

  it('counts bytes, not characters', () => {
    // 11 Myanmar letters = 33 bytes in UTF-8.
    expect(parseApiEnv({ ...valid, OTP_HMAC_SECRET: 'က'.repeat(11) }).OTP_HMAC_SECRET).toBe(
      'က'.repeat(11),
    );
  });

  it.each([
    ['16 bytes', Buffer.alloc(16, 1).toString('base64')],
    ['not base64', 'x'.repeat(44)],
  ])('refuses a MAIL_PAYLOAD_KEY of %s', (_, value) => {
    expect(messageOf({ ...valid, MAIL_PAYLOAD_KEY: value })).toMatch(
      /MAIL_PAYLOAD_KEY must be 32 bytes, base64/,
    );
  });

  it('refuses mailpit in production', () => {
    expect(messageOf({ ...valid, APP_ENV: 'production' })).toMatch(
      /MAIL_TRANSPORT must be resend when APP_ENV is production/,
    );
  });

  it('accepts resend in production', () => {
    expect(
      parseApiEnv({
        ...valid,
        APP_ENV: 'production',
        MAIL_TRANSPORT: 'resend',
        RESEND_API_KEY: 're_x',
        TURNSTILE_SECRET_KEY: REAL_TURNSTILE_SECRET,
      }),
    ).toMatchObject({ MAIL_TRANSPORT: 'resend' });
  });

  it.each(['development', 'test', 'staging'])(
    'refuses resend in %s unless MAIL_ALLOW_REAL=true',
    (appEnv) => {
      const env = {
        ...valid,
        APP_ENV: appEnv,
        MAIL_TRANSPORT: 'resend',
        RESEND_API_KEY: 're_x',
        TURNSTILE_SECRET_KEY: REAL_TURNSTILE_SECRET,
      };
      expect(messageOf(env)).toMatch(
        /MAIL_TRANSPORT resend outside production needs MAIL_ALLOW_REAL=true/,
      );
      expect(parseApiEnv({ ...env, MAIL_ALLOW_REAL: 'true' }).MAIL_TRANSPORT).toBe('resend');
    },
  );

  it('needs RESEND_API_KEY with resend and SMTP_HOST with mailpit', () => {
    expect(
      messageOf({
        ...valid,
        APP_ENV: 'production',
        MAIL_TRANSPORT: 'resend',
        SMTP_HOST: undefined,
      }),
    ).toMatch(/RESEND_API_KEY is required/);
    expect(messageOf({ ...valid, SMTP_HOST: undefined })).toMatch(/SMTP_HOST is required/);
  });

  it.each(['development', 'test'])('allows SESSION_COOKIE_SECURE=false in %s', (appEnv) => {
    expect(
      parseApiEnv({ ...valid, APP_ENV: appEnv, SESSION_COOKIE_SECURE: 'false' })
        .SESSION_COOKIE_SECURE,
    ).toBe(false);
  });

  it.each(['staging', 'production'])('refuses SESSION_COOKIE_SECURE=false in %s', (appEnv) => {
    const env = {
      ...valid,
      APP_ENV: appEnv,
      MAIL_TRANSPORT: 'resend',
      RESEND_API_KEY: 're_x',
      MAIL_ALLOW_REAL: 'true',
      SESSION_COOKIE_SECURE: 'false',
    };
    expect(messageOf(env)).toMatch(
      /SESSION_COOKIE_SECURE may be false only when APP_ENV is development or test/,
    );
  });

  it.each(['SESSION_COOKIE_SECURE', 'MAIL_ALLOW_REAL', 'JOBS_IN_API'])(
    'refuses a %s that is not true or false',
    (name) => {
      expect(messageOf({ ...valid, [name]: 'yes' })).toMatch(new RegExp(name));
    },
  );

  // add-walkin-visit-checkout task 3.5 — the bucket of generated documents (ADR-014).
  it.each([
    'S3_ENDPOINT',
    'S3_REGION',
    'S3_BUCKET_APP',
    'S3_ACCESS_KEY_ID',
    'S3_SECRET_ACCESS_KEY',
  ])('stops the start when %s is missing, naming it', (name) => {
    const rest: Record<string, string> = { ...valid };
    delete rest[name];
    expect(() => parseApiEnv(rest)).toThrow(new RegExp(`${name} is required`));
  });

  // add-attachments-upload task 2.6 — the address of signed links is optional.
  it('S3_PUBLIC_ENDPOINT is optional; when set it must be an http(s) URL', () => {
    expect(parseApiEnv(valid).S3_PUBLIC_ENDPOINT).toBeUndefined();
    expect(parseApiEnv({ ...valid, S3_PUBLIC_ENDPOINT: '' }).S3_PUBLIC_ENDPOINT).toBeUndefined();
    expect(
      parseApiEnv({ ...valid, S3_PUBLIC_ENDPOINT: 'http://localhost:9000' }).S3_PUBLIC_ENDPOINT,
    ).toBe('http://localhost:9000');
    expect(messageOf({ ...valid, S3_PUBLIC_ENDPOINT: 'localhost:9000' })).toMatch(
      /S3_PUBLIC_ENDPOINT/,
    );
  });

  it('refuses an S3_ENDPOINT that is not an http(s) URL', () => {
    expect(messageOf({ ...valid, S3_ENDPOINT: 'localhost:9000' })).toMatch(/S3_ENDPOINT/);
  });
});

// add-public-booking-modal task 1.4 · design D3 · CG-SEC-05 · owner PB-A (a) = A (17/Nov/2026): the bot check's secret
// is required, and a published test secret may not run in `staging` or `production`.
describe('API environment schema · TURNSTILE_SECRET_KEY (task 1.4)', () => {
  const test_secrets = [
    '1x0000000000000000000000000000000AA',
    '2x0000000000000000000000000000000AA',
    '3x0000000000000000000000000000000AA',
  ];
  const real = REAL_TURNSTILE_SECRET;
  // `staging` / `production` need a real mail setup and a secure cookie as well.
  const deployed = (APP_ENV: string, TURNSTILE_SECRET_KEY: string | undefined) => ({
    ...valid,
    APP_ENV,
    MAIL_TRANSPORT: 'resend',
    RESEND_API_KEY: 'resend-key',
    MAIL_ALLOW_REAL: 'true',
    TURNSTILE_SECRET_KEY,
  });

  it('is required in every environment', () => {
    expect(messageOf({ ...valid, TURNSTILE_SECRET_KEY: undefined })).toMatch(
      /TURNSTILE_SECRET_KEY is required/,
    );
    expect(messageOf({ ...valid, TURNSTILE_SECRET_KEY: '' })).toMatch(
      /TURNSTILE_SECRET_KEY is required/,
    );
  });

  it.each(['development', 'test'])('accepts a published test secret in %s', (APP_ENV) => {
    for (const secret of test_secrets) {
      expect(parseApiEnv({ ...valid, APP_ENV, TURNSTILE_SECRET_KEY: secret })).toMatchObject({
        TURNSTILE_SECRET_KEY: secret,
      });
    }
  });

  it.each(['staging', 'production'])('refuses a published test secret in %s', (APP_ENV) => {
    for (const secret of test_secrets) {
      expect(messageOf(deployed(APP_ENV, secret))).toMatch(/TURNSTILE_SECRET_KEY must be the real/);
    }
  });

  it.each(['staging', 'production'])('refuses an empty secret in %s', (APP_ENV) => {
    expect(messageOf(deployed(APP_ENV, ''))).toMatch(/TURNSTILE_SECRET_KEY is required/);
  });

  it.each(['staging', 'production'])('accepts a real secret in %s', (APP_ENV) => {
    expect(parseApiEnv(deployed(APP_ENV, real)).TURNSTILE_SECRET_KEY).toBe(real);
  });

  it('never prints the value of the secret', () => {
    expect(messageOf(deployed('production', test_secrets[0]))).not.toContain(test_secrets[0]);
  });
});
