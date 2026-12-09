import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';

import { FIXTURE_IDS } from '@point/shared/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { BookingOptionsCache, SiteContent, type SiteTag } from '../src/modules/platform/index.js';
import { type SeededApp, startSeededApp } from './helpers/seeded.js';
import { type TestApp, startTestApp } from './helpers/test-app.js';

// add-public-website-pages task 3.4 — the handler of the queue `site.revalidate` (design D5 · ADR-006 action
// item 3 · ADR-002 · spec "The revalidation job refreshes the site and clears the booking options"). Jobs queued
// by `SiteContent.touch` while no worker runs are handled once each when the API starts with its workers: the web
// hook gets the tags with its own key (a test value), the booking-options cache is cleared for the branches the
// tags name (B3 for `branch:B3`, B1 – B3 for `site` / `services`, nothing for `barbers`). A 503 hook fails the
// job after its retries. The web hook is a local stand-in; the cache port is a spy.
const { B1, B2, B3 } = FIXTURE_IDS.branches;

interface HookCall {
  readonly method: string | undefined;
  readonly path: string | undefined;
  readonly key: string | string[] | undefined;
  readonly body: unknown;
}

const calls: HookCall[] = [];
let hookStatus = 200;
let hook: Server;
const cleared: string[][] = [];
let seeded: SeededApp;
let worker: TestApp | undefined;
let runner: TransactionRunner;
let site: SiteContent;

beforeAll(async () => {
  hook = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      calls.push({
        method: req.method,
        path: req.url,
        key: req.headers['x-revalidate-key'],
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown,
      });
      res.writeHead(hookStatus, { 'Content-Type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((done) => hook.listen(0, '127.0.0.1', done));
  // The seed (fixture branches B1 – B3) on a fresh database, with no worker: the jobs wait in their queue.
  seeded = await startSeededApp();
  runner = seeded.app.get(TransactionRunner);
  site = seeded.app.get(SiteContent);
  // hard-delete: CG-TEST-09 — start from an empty queue: only the three jobs of the scenario are handled
  await seeded.prisma.$executeRaw`DELETE FROM pgboss.job WHERE name = 'site.revalidate'`;
  await queue(['home', 'branch:B3']);
  await queue(['site', 'home']);
  await queue(['barbers']);
}, 120_000);

afterAll(async () => {
  await worker?.close();
  await seeded.close();
  await new Promise((done) => hook.close(done));
});

const queue = (tags: readonly SiteTag[]) => runner.run((tx) => site.touch(tx, tags));

const states = () =>
  seeded.prisma.$queryRaw<{ state: string; retry_count: number }[]>`
    SELECT state::text AS state, retry_count FROM pgboss.job
    WHERE name = 'site.revalidate' ORDER BY created_on, id`;

/** Polls until `done(states)` holds; the job states are the only evidence a worker leaves. */
async function until(done: (rows: { state: string; retry_count: number }[]) => boolean) {
  const end = Date.now() + 50_000;
  for (let rows = await states(); !done(rows); rows = await states()) {
    if (Date.now() > end) throw new Error(`jobs still ${JSON.stringify(rows)}`);
    await pause(250);
  }
}

describe('add-public-website-pages · site.revalidate worker (task 3.4)', () => {
  it('the three jobs queued before the start are handled once each: the hook, then the cache port', async () => {
    worker = await startTestApp({
      databaseUrl: seeded.db.url,
      jobs: true,
      env: { WEB_INTERNAL_BASE: `http://127.0.0.1:${(hook.address() as AddressInfo).port}` },
      overrides: [
        { provide: BookingOptionsCache, useValue: { clear: (ids: string[]) => cleared.push(ids) } },
      ],
    });
    await until((rows) => rows.length === 3 && rows.every((row) => row.state === 'completed'));

    expect(await states()).toStrictEqual(
      Array.from({ length: 3 }, () => ({ state: 'completed', retry_count: 0 })),
    );
    // The key is the application's INTERNAL_REVALIDATE_KEY (vitest.int.config.ts: a test value); POST only.
    expect(calls.map((call) => [call.method, call.path])).toStrictEqual(
      Array.from({ length: 3 }, () => ['POST', '/internal/revalidate']),
    );
    expect(new Set(calls.map((call) => call.key))).toStrictEqual(new Set(['r'.repeat(16)]));
    expect(calls.map((call) => JSON.stringify(call.body)).sort()).toStrictEqual(
      [
        JSON.stringify({ tags: ['home', 'branch:B3'] }),
        JSON.stringify({ tags: ['site', 'home'] }),
        JSON.stringify({ tags: ['barbers'] }),
      ].sort(),
    );
    // B3 for `branch:B3`, B1 – B3 for `site`, no call for `barbers`.
    expect(cleared.map((ids) => JSON.stringify(ids)).sort()).toStrictEqual(
      [JSON.stringify([B3]), JSON.stringify([B1, B2, B3])].sort(),
    );
  }, 90_000);

  it('a repeat of a job changes nothing more: the same hook call, the same cache call', async () => {
    calls.length = 0;
    cleared.length = 0;
    await queue(['home', 'branch:B3']);
    await until((rows) => rows.length === 4 && rows.every((row) => row.state === 'completed'));
    expect(calls.map((call) => call.body)).toStrictEqual([{ tags: ['home', 'branch:B3'] }]);
    expect(cleared).toStrictEqual([[B3]]);
  }, 60_000);

  it('a 503 hook fails the job after its retries and leaves the cache alone', async () => {
    calls.length = 0;
    cleared.length = 0;
    hookStatus = 503;
    await queue(['branch:B3']);
    await until((rows) => rows.length === 5 && rows.at(-1)?.state === 'failed');
    // ADR-002: retry limit 3 — the first attempt and its 3 retries all reached the hook and were refused.
    expect((await states()).at(-1)).toStrictEqual({ state: 'failed', retry_count: 3 });
    expect(calls).toHaveLength(4);
    expect(cleared).toStrictEqual([]);
  }, 90_000);
});
