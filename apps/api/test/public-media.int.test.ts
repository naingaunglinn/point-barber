import { randomUUID } from 'node:crypto';

import { EmployeeStatus, ErrorCode } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import sharp from 'sharp';
import type { Test } from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { LOGGER } from '../src/common/logging/logger.js';
import { Attachments, RateLimiter, StorageService } from '../src/modules/platform/index.js';
import { gradientImage } from './helpers/test-images.js';
import { type FixturePerson, type SeededApp, seededApp } from './helpers/seeded.js';

// add-attachments-upload tasks 5.3 / 5.4 / 5.6 — GET /v1/public/media/{id}/{variant} (P8.PUB.05 · P8-RULE-04 ·
// API-LIM-01 · P8-RULE-13 · CG-SEC-09 · design D10): what a visitor without a session may read, what a staff
// session may read besides, the same 404 for everything else, the conditional request after the public check, and
// the limit of 600 a minute per address counted before the row is looked up. Real MinIO for the bucket.
const AUNG: FixturePerson = 'E004';
const MIN: FixturePerson = 'E005';
const NAING: FixturePerson = 'E006';
const UNKNOWN = '0199a3f2-7c1e-7b3a-9d4e-2f6a8c1b5e70';
// The address the limiter keys on: the socket peer without the `::ffff:` prefix of an IPv4-mapped address.
const IP = '127.0.0.1';
const MEDIA = '/api/v1/public/media';

let s: SeededApp;
let companyId: string;
let a: string; // logo-a.png 600 × 600 — a company logo
let b: string; // logo-b.jpg 800 × 600 — a company logo
let p: string; // photo-aung.jpg 1200 × 900 — Ko Aung's photo
let pn: string; // Ko Naing's photo
let staging: string; // Ko Aung's staging row
let document: string; // a kind-1 file of an employee
let receipt: string; // a receipt row of a sale

async function upload(
  who: FixturePerson,
  file: Buffer,
  name: string,
  purpose: string,
): Promise<string> {
  const { cookie } = await s.signIn(who);
  const res = await s.http
    .post('/api/v1/attachments')
    .set('Cookie', cookie)
    .field('purpose', purpose)
    .attach('file', file, name);
  expect(res.status).toBe(201);
  return String((res.body as { id: unknown }).id);
}

/** Links an uploaded file to its owner as the owner's code will (`link` is a later part). */
const link = (id: string, entity_type: string, entity_id: string, kind = 2) =>
  s.prisma.attachments.update({ where: { id }, data: { entity_type, entity_id, kind } });

const get = (path: string, headers: Record<string, string> = {}): Test => {
  let request = s.raw.get(`${MEDIA}${path}`);
  for (const [name, value] of Object.entries(headers)) request = request.set(name, value);
  return request;
};

beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T10:05:00+06:30'));
  companyId = (await s.prisma.companies.findFirstOrThrow({ select: { id: true } })).id;
  a = await upload(AUNG, await gradientImage('png', 600, 600), 'logo-a.png', 'image');
  b = await upload(AUNG, await gradientImage('jpeg', 800, 600), 'logo-b.jpg', 'image');
  p = await upload(AUNG, await gradientImage('jpeg', 1200, 900), 'photo-aung.jpg', 'image');
  pn = await upload(AUNG, await gradientImage('jpeg', 1200, 900), 'photo-naing.jpg', 'image');
  staging = await upload(AUNG, await gradientImage('png', 600, 600), 'staging.png', 'image');
  document = await upload(AUNG, Buffer.from('%PDF-1.7\n'), 'nrc-front.pdf', 'document');
  await link(b, 'companies', companyId);
  await link(p, 'employees', FIXTURE_IDS.employees[AUNG]);
  await link(pn, 'employees', FIXTURE_IDS.employees[NAING]);
  await link(document, 'employees', FIXTURE_IDS.employees[AUNG], 1);
  receipt = randomUUID();
  await s.prisma.attachments.create({
    data: {
      id: receipt,
      company_id: companyId,
      entity_type: 'sales',
      entity_id: randomUUID(),
      kind: 2,
      storage_key: `att/2026/10/${receipt}/original.png`,
      file_name: 'receipt.png',
      mime_type: 'image/png',
      size_bytes: 1_000n,
      uploaded_by_user_id: FIXTURE_IDS.users.E001,
      uploaded_at: new Date('2026-10-05T09:00:00+06:30'),
    },
  });
}, 120_000);
afterAll(() => s.close());
beforeEach(() => {
  vi.restoreAllMocks();
  s.app.get(RateLimiter).reset();
});

describe('Scenario: The logo is public', () => {
  it('original — 200 with the type, the public cache rule and the ETag of the requested variant', async () => {
    const res = await get(`/${b}/original`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
    expect(res.headers['etag']).toBe(`"${b}-original"`);
    expect(res.headers['content-length']).toBe(String(Buffer.byteLength(res.body as Buffer)));
  });

  it('A smaller size is WebP, 400 px wide', async () => {
    const res = await get(`/${b}/w400`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['etag']).toBe(`"${b}-w400"`);
    expect((await sharp(res.body as Buffer).metadata()).width).toBe(400);
  });

  it('Conditional request while public — 304 with no body', async () => {
    const res = await get(`/${b}/original`, { 'If-None-Match': `"${b}-original"` });
    expect(res.status).toBe(304);
    expect(res.headers['etag']).toBe(`"${b}-original"`);
    expect(res.text ?? '').toBe('');
  });

  it('Replaced logo disappears, even for a conditional request', async () => {
    const replaced = await upload(
      AUNG,
      await gradientImage('jpeg', 800, 600),
      'logo-c.jpg',
      'image',
    );
    await link(replaced, 'companies', companyId);
    await s.prisma.attachments.update({
      where: { id: replaced },
      data: { deleted_at: new Date(), deleted_by_user_id: null },
    });
    const res = await get(`/${replaced}/original`, { 'If-None-Match': `"${replaced}-original"` });
    expect([res.status, res.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
  });

  it('Scenario: A size that was not made — w1600 of the 600 px logo is the original PNG', async () => {
    await link(a, 'companies', companyId);
    const res = await get(`/${a}/w1600`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['etag']).toBe(`"${a}-w1600"`);
  });

  it('Scenario: A variant name outside the list — 404', async () => {
    const res = await get(`/${b}/w300`);
    expect([res.status, res.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
  });
});

describe('Scenario: Unknown, staging, document and receipt look the same', () => {
  it('all four are 404 not_found with the same members', async () => {
    const answers = await Promise.all(
      [UNKNOWN, staging, document, receipt].map((id) => get(`/${id}/original`)),
    );
    const shapes = answers.map((res) => {
      const { request_id: _request, ...body } = res.body as Record<string, unknown>;
      return [res.status, body];
    });
    expect(shapes[0]?.[0]).toBe(404);
    for (const shape of shapes) expect(shape).toStrictEqual(shapes[0]);
    expect(JSON.stringify(answers.map((res) => res.body))).not.toContain(staging);
  });

  it('a deleted row is the same 404', async () => {
    const gone = await upload(AUNG, await gradientImage('png', 600, 600), 'gone.png', 'image');
    await link(gone, 'companies', companyId);
    await s.prisma.attachments.update({
      where: { id: gone },
      data: { deleted_at: new Date(), deleted_by_user_id: null },
    });
    expect((await get(`/${gone}/original`)).status).toBe(404);
  });
});

describe("Scenario: A barber's photo follows the public profile", () => {
  it('false: 404 to a visitor, 200 with a private cache to a signed-in colleague', async () => {
    await s.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees[AUNG] },
      data: { public_profile: false },
    });
    expect((await get(`/${p}/w400`)).status).toBe(404);
    const { cookie } = await s.signIn(MIN);
    const res = await get(`/${p}/w400`, { Cookie: cookie });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('private, max-age=3600');
  });

  it('a staff session never gets a 304: the conditional header is ignored on the private branch', async () => {
    const { cookie } = await s.signIn(MIN);
    const res = await get(`/${p}/w400`, { Cookie: cookie, 'If-None-Match': `"${p}-w400"` });
    expect(res.status).toBe(200);
  });

  it('Scenario: The profile is switched on, and an inactive employee — public for Ko Aung, 404 for Ko Naing', async () => {
    await s.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees[AUNG] },
      data: { public_profile: true },
    });
    await s.prisma.employees.update({
      where: { id: FIXTURE_IDS.employees[NAING] },
      data: { public_profile: true, status: EmployeeStatus.INACTIVE },
    });
    const open = await get(`/${p}/w400`);
    expect(open.status).toBe(200);
    expect(open.headers['cache-control']).toBe('public, max-age=86400');
    expect((await get(`/${pn}/w400`)).status).toBe(404);
  });
});

describe('Scenario: The object is gone from the bucket', () => {
  it('404 not_found and one warn line with the attachment id', async () => {
    const lost = await upload(AUNG, await gradientImage('png', 600, 600), 'lost.png', 'image');
    await link(lost, 'companies', companyId);
    const row = await s.prisma.attachments.findUniqueOrThrow({
      where: { id: lost },
      select: { storage_key: true },
    });
    await s.app.get(StorageService).delete(row.storage_key);
    const warn = vi.spyOn(s.app.get<{ warn(...args: unknown[]): void }>(LOGGER), 'warn');
    const res = await get(`/${lost}/original`);
    expect([res.status, res.body.code]).toStrictEqual([404, ErrorCode.NOT_FOUND]);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { attachment_id: lost },
      'attachment.object_missing',
    );
  });
});

describe('Public media has its own limit of 600 requests a minute per address', () => {
  it('Scenario: The 601st request — the first 600 are 200, the 601st is 429 with retry_after', async () => {
    // 600 requests in batches of 50 (each streams the object from MinIO); the 601st follows alone.
    for (let batch = 0; batch < 12; batch += 1) {
      const answers = await Promise.all(Array.from({ length: 50 }, () => get(`/${b}/w400`)));
      expect(answers.map((answer) => answer.status)).toStrictEqual(Array<number>(50).fill(200));
    }
    const res = await get(`/${b}/w400`);
    expect([res.status, res.body.code]).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
    const retryAfter: unknown = res.body.retry_after;
    expect(typeof retryAfter === 'number' && retryAfter >= 1 && retryAfter <= 60).toBe(true);
    expect(res.headers['retry-after']).toBe(String(retryAfter));
  }, 60_000); // a time budget only: 600 streamed answers take longer than the default 15 s on a busy machine

  it('Scenario: Unknown ids are counted too — the 601st is 429 and made no database read', async () => {
    const limiter = s.app.get(RateLimiter);
    for (let i = 0; i < 600; i += 1)
      expect(limiter.hit('public-media', IP, 600, 60).allowed).toBe(true);
    const lookup = vi.spyOn(s.app.get(Attachments), 'findLive');
    const res = await get(`/${UNKNOWN}/w400`);
    expect([res.status, res.body.code]).toStrictEqual([429, ErrorCode.RATE_LIMITED]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('Scenario: A staff session is not limited', async () => {
    const limiter = s.app.get(RateLimiter);
    for (let i = 0; i < 600; i += 1) limiter.hit('public-media', IP, 600, 60);
    const { cookie } = await s.signIn(MIN);
    expect((await get(`/${b}/w400`, { Cookie: cookie })).status).toBe(200);
    expect((await get(`/${b}/w400`)).status).toBe(429);
  });

  it('the key of the web server is no exemption here (task 5.8)', async () => {
    const limiter = s.app.get(RateLimiter);
    for (let i = 0; i < 600; i += 1) limiter.hit('public-media', IP, 600, 60);
    const res = await get(`/${b}/w400`, { 'X-Internal-Key': 's'.repeat(16) });
    expect(res.status).toBe(429);
  });

  it('Scenario: Separate from the JSON limit — 60 requests to a 60-class route leave the media path open', async () => {
    const limiter = s.app.get(RateLimiter);
    for (let i = 0; i < 60; i += 1) limiter.hit('public:read', IP, 60, 60);
    expect((await s.raw.get('/api/v1/public/branches')).status).toBe(429);
    expect((await get(`/${b}/w400`)).status).toBe(200);
  });
});
