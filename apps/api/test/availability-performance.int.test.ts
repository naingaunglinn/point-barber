import { randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';

import { LeaveStatus } from '@point/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PrismaService } from '../src/common/database/prisma.service.js';
import { TransactionRunner } from '../src/common/database/transaction-runner.js';
import { Availability } from '../src/modules/scheduling/index.js';
import {
  B3,
  HAIRCUT,
  KO_AUNG,
  KO_MIN,
  NOW,
  datesOf,
  leaveRow,
  mmt,
  visitRow,
} from './builders/availability.js';
import { request } from './helpers/availability.js';
import { createPerson } from './helpers/people.js';
import { type SentQuery, queriesOf } from './helpers/statements.js';
import { expectQueryCount } from './helpers/query-count.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-availability-lookup task 6.2 · design D9 — the performance check on a generated set: 15 barbers at B3, each
// with 60 days of shifts, four bookings a day and four one-day leaves; P2.AVL.01 over the whole window with any
// barber must stay inside the staff budget (booking actions API p95 ≤ 400 ms — CG-PERF-01 · AD-PERF-01). The test
// also re-runs the statements of D4 queries 8 – 11 under `EXPLAIN (ANALYZE, BUFFERS)`; the plans are written to
// `$AVAILABILITY_EXPLAIN_FILE` when it is set, and are the ones the pull request A5 quotes.
let s: SeededApp;
let prisma: PrismaService;
let barbers: string[] = [];

const DAYS = 60;

/** The results the pull request A5 quotes: written to `$AVAILABILITY_EXPLAIN_FILE` when it is set. */
const report = (text: string): void => {
  console.log(text);
  const file = process.env.AVAILABILITY_EXPLAIN_FILE;
  if (file !== undefined) appendFileSync(file, `${text}\n`);
};
const BUDGET_MS = 400;
// No test of this repository asserts wall-clock time in CI (a shared runner's speed is not ours to promise), so the
// 400 ms of CG-PERF-01 is asserted when `AVAILABILITY_P95_STRICT=1` (the local run whose numbers the pull request
// quotes); otherwise a ceiling four times as high still catches a strip that went wrong by an order of magnitude.
const LIMIT_MS = process.env.AVAILABILITY_P95_STRICT === '1' ? BUDGET_MS : BUDGET_MS * 4;
const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

beforeAll(async () => {
  const file = process.env.AVAILABILITY_EXPLAIN_FILE;
  if (file !== undefined) writeFileSync(file, '');
  s = await seededApp(NOW);
  prisma = s.app.get(PrismaService);
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const extra: string[] = [];
  for (let index = 0; index < 13; index += 1) {
    const person = await createPerson(prisma, company.id, {
      branches: [{ id: B3, from: '2026-09-01' }],
    });
    await prisma.employee_service_eligibilities.create({
      data: {
        id: randomUUID(),
        employee_id: person.employeeId,
        branch_id: B3,
        service_id: HAIRCUT,
        home_allowed: false,
        effective_from: day('2026-09-01'),
      },
    });
    extra.push(person.employeeId);
  }
  barbers = [KO_AUNG, KO_MIN, ...extra];
  const dates = datesOf('2026-10-05', '2026-12-03');
  expect(dates).toHaveLength(DAYS);
  await prisma.schedule_shifts.updateMany({
    where: { employee_id: { in: barbers }, archived_at: null },
    data: { archived_at: NOW },
  });
  await prisma.schedule_shifts.createMany({
    data: barbers.flatMap((employee) =>
      dates.map((date) => ({
        id: randomUUID(),
        employee_id: employee,
        branch_id: B3,
        shift_date: day(date),
        starts_at: mmt(date, '09:00'),
        ends_at: mmt(date, '21:00'),
        source: 1,
      })),
    ),
  });
  const customer = await prisma.customers.findFirstOrThrow({ select: { id: true } });
  const user = await prisma.users.findFirstOrThrow({ select: { id: true } });
  await prisma.bookings.createMany({
    data: barbers.flatMap((employee) =>
      dates.flatMap((date) =>
        ['10:00', '12:00', '15:00', '18:00'].map((start) => ({
          id: randomUUID(),
          branch_id: B3,
          customer_id: customer.id,
          customer_name: 'Generated',
          booked_employee_id: employee,
          location_type: 1,
          channel: 2,
          created_by_user_id: user.id,
          starts_at: mmt(date, start),
          ends_at: new Date(mmt(date, start).getTime() + 30 * 60_000),
          block_starts_at: mmt(date, start),
          block_ends_at: new Date(mmt(date, start).getTime() + 30 * 60_000),
          business_date: day(date),
          status: 1,
          manage_token_hash: `generated-${randomUUID()}`,
        })),
      ),
    ),
  });
  for (const [index, employee] of barbers.entries()) {
    for (let k = 0; k < 4; k += 1) {
      const date = dates[3 + 14 * k + (index % 10)] ?? dates[0] ?? '2026-10-05';
      await leaveRow(prisma, { employee, start: date, status: LeaveStatus.APPROVED });
    }
  }
  await prisma.$executeRawUnsafe('ANALYZE');
}, 300_000);
afterAll(() => s.close());

const strip = () => s.app.get(Availability).dates(prisma, request());

describe('the generated set (15 barbers × 60 days — design D9)', () => {
  it('Scenario: the set is the size the design names', async () => {
    expect(
      await prisma.schedule_shifts.count({ where: { archived_at: null } }),
    ).toBeGreaterThanOrEqual(15 * DAYS);
    expect(await prisma.bookings.count()).toBe(15 * DAYS * 4);
    const answer = await strip();
    expect(answer.days).toHaveLength(15);
    expect(
      answer.days.every((entry) => entry.state === 'available' || entry.state === 'full'),
    ).toBe(true);
  });

  it('Scenario: the function alone, inside the read-only snapshot the controller uses — without and with walk-ins', async () => {
    const runner = s.app.get(TransactionRunner);
    const availability = s.app.get(Availability);
    const once = () => runner.snapshot((db) => availability.dates(db, request()));
    const measure = async (label: string): Promise<void> => {
      for (let warm = 0; warm < 3; warm += 1) await once();
      const times: number[] = [];
      for (let run = 0; run < 20; run += 1) {
        const started = performance.now();
        await once();
        times.push(performance.now() - started);
      }
      times.sort((x, y) => x - y);
      report(
        `availability.dates alone, ${label}: p50 ${times[10]?.toFixed(1)} ms · p95 ${times[18]?.toFixed(1)} ms (20 runs)`,
      );
      expect(times[18] ?? Infinity).toBeLessThanOrEqual(LIMIT_MS);
    };
    const quiet = await expectQueryCount(strip, 16);
    report(`availability strip statements, no walk-in in progress: ${quiet.count}`);
    await measure('no walk-in in progress');
    // In-progress walk-ins of today: the visit loads of D4 queries 11 – 14 run because today is in the range.
    for (const employee of barbers.slice(0, 3)) {
      await visitRow(prisma, { employee, date: '2026-10-05', start: '09:50', lines: [HAIRCUT] });
    }
    await measure('3 walk-ins in progress');
  });

  it('Scenario: the strip over the whole window with any barber — p95 ≤ 400 ms through HTTP', async () => {
    const { cookie } = await s.signIn('E004');
    const get = () =>
      s.http
        .get(`/api/v1/availability/dates?branch_id=${B3}&item=${HAIRCUT}`)
        .set('Cookie', cookie);
    for (let warm = 0; warm < 5; warm += 1) expect((await get()).status).toBe(200);
    const times: number[] = [];
    for (let run = 0; run < 40; run += 1) {
      const started = performance.now();
      const res = await get();
      times.push(performance.now() - started);
      expect(res.status).toBe(200);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1] ?? Infinity;
    report(
      `availability strip, 15 barbers × ${DAYS} days: p50 ${times[20]?.toFixed(1)} ms · p95 ${p95.toFixed(1)} ms · max ${times.at(-1)?.toFixed(1)} ms (40 runs)`,
    );
    expect(p95).toBeLessThanOrEqual(LIMIT_MS);
  });

  it('Scenario: the statements stay fixed — the strip with in-progress walk-ins', async () => {
    const { count } = await expectQueryCount(strip, 23);
    report(`availability strip statements with 3 in-progress walk-ins: ${count}`);
  });

  it('Scenario: EXPLAIN (ANALYZE, BUFFERS) of queries 8 – 11', async () => {
    const sent = await queriesOf(strip);
    const tables = [
      ['8 shifts', 'schedule_shifts'],
      ['9 leaves', 'leaves'],
      ['10 booking blocks', 'bookings'],
      ['11 visits', 'visits'],
    ] as const;
    const plans: string[] = [];
    for (const [label, table] of tables) {
      const query: SentQuery | undefined = sent.find(
        (candidate) =>
          candidate.sql.trimStart().startsWith('SELECT') &&
          new RegExp(`FROM (?:"public"\\.)?"?${table}"?\\b`).test(candidate.sql),
      );
      expect(query, `no statement reads ${table}`).toBeDefined();
      if (query === undefined) continue;
      const rows = await prisma.$queryRawUnsafe<Record<string, string>[]>(
        `EXPLAIN (ANALYZE, BUFFERS) ${query.sql}`,
        ...query.args,
      );
      plans.push(
        `-- query ${label}\n${query.sql}\n${rows.map((row) => row['QUERY PLAN']).join('\n')}`,
      );
    }
    const out = plans.join('\n\n');
    report(out);
    expect(plans).toHaveLength(4);
  });
});
