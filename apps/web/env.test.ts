import { describe, expect, it } from 'vitest';

import { parseWebEnv, type RawWebEnv } from './env';

// Technical guarantee, no spec scenario (task 5.2): the web app reads its environment through one
// validated schema, and a missing variable stops it with the variable's name.
const complete: RawWebEnv = {
  SITE_ORIGIN: 'https://point.test',
  APP_ORIGIN: 'https://app.point.test',
  APP_VERSION: '0.1.0',
  NEXT_PUBLIC_API_BASE: '/api/v1',
  API_INTERNAL_BASE: 'http://api:3001/api/v1',
  INTERNAL_SSR_KEY: 's'.repeat(16),
  INTERNAL_REVALIDATE_KEY: 'r'.repeat(16),
  APP_ENV: 'staging',
  SENTRY_DSN_WEB: 'https://public@o0.ingest.sentry.io/2',
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
};

describe('apps/web/env.ts (CG-SEC-05 · ADR-009 action item 3 · design D11)', () => {
  it('reads a complete environment', () => {
    expect(parseWebEnv(complete)).toEqual(complete);
  });

  it('defaults APP_VERSION to 0.0.0-dev when it is not set or empty', () => {
    expect(parseWebEnv({ ...complete, APP_VERSION: undefined }).APP_VERSION).toBe('0.0.0-dev');
    expect(parseWebEnv({ ...complete, APP_VERSION: '' }).APP_VERSION).toBe('0.0.0-dev');
  });

  it.each([
    'SITE_ORIGIN',
    'APP_ORIGIN',
    'NEXT_PUBLIC_API_BASE',
    'API_INTERNAL_BASE',
    'INTERNAL_SSR_KEY',
    'INTERNAL_REVALIDATE_KEY',
    'TURNSTILE_SITE_KEY',
    'APP_ENV',
  ] as const)('fails with the name of the missing variable %s', (name) => {
    expect(() => parseWebEnv({ ...complete, [name]: undefined })).toThrow(`${name} is required`);
  });

  it('names every failing variable in one error', () => {
    expect(() => parseWebEnv({ ...complete, SITE_ORIGIN: '', APP_ORIGIN: undefined })).toThrow(
      'Invalid web app environment: SITE_ORIGIN is required; APP_ORIGIN is required',
    );
  });

  it('fails on an origin with a path', () => {
    expect(() => parseWebEnv({ ...complete, SITE_ORIGIN: 'https://point.test/' })).toThrow(
      'SITE_ORIGIN must be an origin',
    );
  });

  // A failed z.url() stops the origin refinement, so the variable gets one message, not a TypeError.
  it.each(['SITE_ORIGIN', 'APP_ORIGIN'] as const)(
    'fails with the variable name when %s is not a URL at all',
    (name) => {
      expect(() => parseWebEnv({ ...complete, [name]: 'point.test' })).toThrow(
        new Error(`Invalid web app environment: ${name} Invalid URL`),
      );
    },
  );

  it('fails on a browser API base that is not a same-origin path', () => {
    expect(() =>
      parseWebEnv({ ...complete, NEXT_PUBLIC_API_BASE: 'https://app.point.test/api/v1' }),
    ).toThrow('NEXT_PUBLIC_API_BASE must be a same-origin path');
  });

  // add-staging-deploy design D10: error reporting is off without a DSN.
  it('reads an empty SENTRY_DSN_WEB as not set, and refuses one that is not a URL', () => {
    expect(parseWebEnv({ ...complete, SENTRY_DSN_WEB: '' }).SENTRY_DSN_WEB).toBeUndefined();
    expect(() => parseWebEnv({ ...complete, SENTRY_DSN_WEB: 'sentry' })).toThrow('SENTRY_DSN_WEB');
  });

  // add-public-website-pages task 3.1 — ADR-009: the revalidate key is its own secret.
  it('refuses a revalidate key shorter than 16 characters or equal to the SSR key', () => {
    expect(() => parseWebEnv({ ...complete, INTERNAL_REVALIDATE_KEY: 'r'.repeat(15) })).toThrow(
      'INTERNAL_REVALIDATE_KEY must be at least 16 characters',
    );
    expect(() =>
      parseWebEnv({ ...complete, INTERNAL_REVALIDATE_KEY: complete.INTERNAL_SSR_KEY }),
    ).toThrow('INTERNAL_REVALIDATE_KEY must differ from INTERNAL_SSR_KEY');
  });

  it('never reads INTERNAL_OPS_KEY (the web container does not hold it)', () => {
    expect(Object.keys(parseWebEnv(complete))).not.toContain('INTERNAL_OPS_KEY');
  });

  it('refuses an unknown APP_ENV', () => {
    expect(() => parseWebEnv({ ...complete, APP_ENV: 'prod' })).toThrow('APP_ENV');
  });
});
