import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';

import type { AppConfig } from '../../../common/config/config.js';
import { TurnstileVerifier, TURNSTILE_TIMEOUT_MS } from './captcha-verifier.js';

// add-public-booking-modal task 4.3 — the Turnstile verifier against a stub HTTP server (design D8 · D-BKG-21 ·
// owner PB-A (a) (b) = A): success for the site host → ok; `success` false → failed; another hostname → failed;
// an answer after the timeout → unavailable; no `remoteip` in the posted form. The published test secret answers
// `hostname: "example.com"` (recorded 08/Dec/2026: success true, hostname example.com, metadata
// result_with_testing_key), which is why the hostname check is skipped exactly for it.
const REAL = '0x4AAAAAAAreal-secret-of-the-site-0000';
const PUBLISHED = '1x0000000000000000000000000000000AA';

let server: Server;
let url = '';
let posted: URLSearchParams | undefined;
let answer: { delayMs?: number; body: unknown; raw?: string } = { body: {} };

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      posted = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      setTimeout(() => {
        res.setHeader('Content-Type', 'application/json');
        res.end(answer.raw ?? JSON.stringify(answer.body));
      }, answer.delayMs ?? 0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/siteverify`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));
beforeEach(() => {
  posted = undefined;
  answer = { body: {} };
});

const log = { warn: vi.fn() };
const verifier = (secret = REAL, timeoutMs = 400) =>
  new TurnstileVerifier(
    { env: { TURNSTILE_SECRET_KEY: secret, SITE_ORIGIN: 'https://point.test' } } as AppConfig,
    log as unknown as Logger,
    { url, timeoutMs },
  );

describe('TurnstileVerifier (task 4.3 · 4.4)', () => {
  it('is ok for success on the site host, and posts the secret and the token without remoteip', async () => {
    answer = { body: { success: true, hostname: 'point.test', 'error-codes': [] } };
    expect(await verifier().verify('cf-ok')).toBe('ok');
    expect(posted?.get('secret')).toBe(REAL);
    expect(posted?.get('response')).toBe('cf-ok');
    expect([...(posted?.keys() ?? [])].sort()).toStrictEqual(['response', 'secret']);
  });

  it('is failed when success is false, and logs the codes only', async () => {
    answer = { body: { success: false, 'error-codes': ['invalid-input-response'] } };
    expect(await verifier().verify('cf-bad-token-value')).toBe('failed');
    expect(JSON.stringify(log.warn.mock.calls)).toContain('invalid-input-response');
    expect(JSON.stringify(log.warn.mock.calls)).not.toContain('cf-bad-token-value');
  });

  it('is failed for another hostname with a real secret', async () => {
    answer = { body: { success: true, hostname: 'evil.test' } };
    expect(await verifier().verify('cf-ok')).toBe('failed');
  });

  it('skips the hostname check for a published test secret (its answer names example.com)', async () => {
    answer = { body: { success: true, hostname: 'example.com' } };
    expect(await verifier(PUBLISHED).verify('cf-ok')).toBe('ok');
  });

  it('is unavailable when the answer is late', async () => {
    answer = { delayMs: 800, body: { success: true, hostname: 'point.test' } };
    expect(await verifier(REAL, 200).verify('cf-ok')).toBe('unavailable');
  });

  it('is unavailable when siteverify cannot be reached or answers nonsense', async () => {
    const gone = new TurnstileVerifier(
      { env: { TURNSTILE_SECRET_KEY: REAL, SITE_ORIGIN: 'https://point.test' } } as AppConfig,
      log as unknown as Logger,
      { url: 'http://127.0.0.1:9/siteverify', timeoutMs: 400 },
    );
    expect(await gone.verify('cf-ok')).toBe('unavailable');
    answer = { body: {}, raw: 'not json' };
    expect(await verifier().verify('cf-ok')).toBe('unavailable');
  });

  it('allows three seconds for the answer (design D8)', () => {
    expect(TURNSTILE_TIMEOUT_MS).toBe(3_000);
  });
});
