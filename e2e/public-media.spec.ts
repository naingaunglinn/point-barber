import type { APIRequestContext } from '@playwright/test';
import { z } from 'zod';

import { expect, test } from './fixtures.js';
import { readJson } from './helpers/json.js';
import { APP_HEADERS } from './helpers/sign-in.js';
import { restartApi, sql } from './helpers/stack.js';
import { PEOPLE, apiAs, sessionOf } from './helpers/walkin.js';

// add-attachments-upload task 5.8 (P8.PUB.05 · P8-RULE-04 · ADR-009) — the public media path answers 200 on both
// hosts, point.test and app.point.test, through Caddy. Ko Aung uploads a logo (the smallest PNG), the row is linked
// to the company the way `Attachments.link` leaves it (entity `companies`, kind 2; the owning form of
// add-company-profile is a later change), and a visitor without a session reads it. The row is removed again at the
// end, so no logo stays in the stack. Code requests in this file: 1, verifies: 1 (≤ 8 each — e2e/README.md).

test.describe.configure({ mode: 'serial' });

// A 1 × 1 PNG (67 bytes).
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const created = z.looseObject({ id: z.string() });

let aung: APIRequestContext;
let logo = '';

test.beforeAll(async ({ playwright }) => {
  // Empties the per-IP code-sign-in limiter before this file's code request (e2e/README.md).
  await restartApi(playwright);
  aung = await apiAs(playwright, await sessionOf(playwright, PEOPLE.aung));
  const res = await aung.post('/api/v1/attachments', {
    headers: APP_HEADERS,
    multipart: {
      file: { name: 'logo-a.png', mimeType: 'image/png', buffer: PNG },
      purpose: 'image',
    },
  });
  expect(res.status()).toBe(201);
  logo = (await readJson(created, res)).id;
  // What `Attachments.link` does to a staging row: the owner and the kind (the integration test of the module
  // covers the call itself).
  sql(
    `UPDATE attachments SET entity_type = 'companies', kind = 2,
       entity_id = (SELECT id FROM companies ORDER BY id LIMIT 1) WHERE id = '${logo}';`,
  );
});

test.afterAll(async () => {
  // The system soft-deletes a replaced logo this way (D-DAT-05): `deleted_by_user_id` stays NULL.
  sql(`UPDATE attachments SET deleted_at = now() WHERE id = '${logo}' AND deleted_at IS NULL;`);
  await aung.dispose();
});

test.describe('add-attachments-upload · data-management · The public media path serves website images', () => {
  test('Scenario: The logo is 200 on the public host and on the staff host', async ({
    site,
    app,
  }) => {
    for (const host of [site, app]) {
      const res = await host.get(`/api/v1/public/media/${logo}/original`);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toBe('image/png');
      expect(res.headers()['cache-control']).toBe('public, max-age=86400');
      expect(res.headers().etag).toBe(`"${logo}-original"`);
      expect(res.headers()).not.toHaveProperty('set-cookie');
    }
  });

  test('Scenario: A removed logo is 404 on both hosts', async ({ site, app }) => {
    sql(`UPDATE attachments SET deleted_at = now() WHERE id = '${logo}';`);
    for (const host of [site, app]) {
      expect((await host.get(`/api/v1/public/media/${logo}/original`)).status()).toBe(404);
    }
  });
});
