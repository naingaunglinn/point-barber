import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Jobs } from '../src/modules/platform/jobs/jobs.service.js';
import { jobRow, ownerBoss } from './builders/jobs.js';
import { type SeededApp, seededApp } from './helpers/seeded.js';

// add-data-import task 1.7 - `Jobs.openSingletons(queue, keys)` answers the keys held by a job that is
// `created`, `retry` or `active`; a finished job, another queue and an empty list do not count.
let s: SeededApp;
let boss: PgBoss;
beforeAll(async () => {
  s = await seededApp(new Date('2026-10-05T11:00:00+06:30'));
  boss = await ownerBoss(s.db.ownerUrl);
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await s.close();
});

const open = (queue: string, keys: readonly string[]) =>
  s.app.get(Jobs).openSingletons(queue, keys);

describe('add-data-import · Jobs.openSingletons', () => {
  it('finds the keys of created, retry and active jobs and no others', async () => {
    await jobRow(boss, 'import.run', 'created', { singletonKey: 'import:a1:validate' });
    await jobRow(boss, 'import.run', 'retry', { singletonKey: 'import:a2:validate' });
    await jobRow(boss, 'import.run', 'active', { singletonKey: 'import:a3:confirm' });
    await jobRow(boss, 'import.run', 'completed', {
      singletonKey: 'import:a4:validate',
      completedOn: new Date('2026-10-05T10:00:00+06:30'),
    });
    await jobRow(boss, 'import.run', 'failed', {
      singletonKey: 'import:a5:confirm',
      completedOn: new Date('2026-10-05T10:00:00+06:30'),
    });
    await jobRow(boss, 'import.run', 'cancelled', { singletonKey: 'import:a6:confirm' });
    const keys = [
      'import:a1:validate',
      'import:a2:validate',
      'import:a3:confirm',
      'import:a4:validate',
      'import:a5:confirm',
      'import:a6:confirm',
      'import:a7:validate',
    ];
    const found = await open('import.run', keys);
    expect([...found].sort()).toStrictEqual([
      'import:a1:validate',
      'import:a2:validate',
      'import:a3:confirm',
    ]);
  });

  it('does not match a key held by another queue', async () => {
    await jobRow(boss, 'export.run', 'created', { singletonKey: 'import:b1:validate' });
    expect([...(await open('import.run', ['import:b1:validate']))]).toStrictEqual([]);
  });

  it('asks nothing for an empty list', async () => {
    expect((await open('import.run', [])).size).toBe(0);
  });
});
