import { randomUUID } from 'node:crypto';

import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { compose, restartApi } from './helpers/stack.js';
import { PEOPLE, apiAs, sessionOf } from './helpers/walkin.js';

// add-attachments-upload tasks 7.5 and 7.6 (ADR-009 · API-LIM-03 · R7 · ADR-014 action item 3) — what the edge and
// the bucket do with an upload, through the Caddy and the MinIO of the compose stack. Ko Aung uploads a PDF of
// exactly 10 × 1,048,576 bytes (the largest file the setting `system.upload_max_mb` = 10 allows); the same request
// with 12,000,000 bytes is stopped by the edge. Code requests in this file: 1, verifies: 1 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

const MB10 = 10 * 1_048_576;
const created = z.looseObject({ id: z.string() });
const link = z.object({ url: z.string(), expires_at: z.string() });

/** A PDF header followed by zero bytes up to `length`: trailing bytes are ignored, the type is read from the first. */
const pdfOf = (length: number): Buffer =>
  Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(length - 9)]);

let aung: APIRequestContext;

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code request (e2e/README.md).
  await restartApi(playwright);
  aung = await apiAs(playwright, await sessionOf(playwright, PEOPLE.aung));
});

test.afterAll(async () => {
  await aung.dispose();
});

const upload = (file: Buffer, requestId: string, name: string) =>
  aung.post('/api/v1/attachments', {
    headers: { ...APP_HEADERS, 'X-Request-Id': requestId },
    multipart: { file: { name, mimeType: 'application/pdf', buffer: file }, purpose: 'document' },
  });

/** Whether any line of the API's log names the request id. */
const apiLogged = (requestId: string): boolean =>
  compose('logs --no-color --no-log-prefix api').includes(requestId);

let attachmentId = '';

test.describe('add-attachments-upload · data-management · The edge caps a request body at 11 MB', () => {
  test('Scenario: The largest allowed upload passes the edge', async () => {
    const requestId = randomUUID();
    const res = await upload(pdfOf(MB10), requestId, 'boundary-10mb.pdf');
    expect(res.status()).toBe(201);
    attachmentId = (await readJson(created, res)).id;
    // The positive control of the next case: the API's log does carry the request id of a request that reached it.
    await expect.poll(() => apiLogged(requestId)).toBe(true);
  });

  test('Scenario: A body above the cap is refused by the edge and never reaches the API', async () => {
    const requestId = randomUUID();
    const res = await upload(pdfOf(12_000_000), requestId, 'too-big.pdf');
    expect(res.status()).toBe(413);
    expect(res.headers()).not.toHaveProperty('x-request-id');
    expect(apiLogged(requestId)).toBe(false);
  });
});

test.describe('add-attachments-upload · data-management · The browser is allowed to load signed files and nothing else', () => {
  test('Scenario: An object URL without its signature is refused by the bucket', async ({
    playwright,
  }) => {
    expect(attachmentId).not.toBe('');
    const { url } = await readJson(link, await aung.get(`/api/v1/attachments/${attachmentId}/url`));
    const anonymous = await playwright.request.newContext({ ignoreHTTPSErrors: true });
    try {
      expect((await anonymous.get(url)).status()).toBe(200);
      const [unsigned = ''] = url.split('?');
      expect(unsigned).not.toBe(url);
      expect((await anonymous.get(unsigned)).status()).toBe(403);
    } finally {
      await anonymous.dispose();
    }
  });
});
