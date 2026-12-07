import type { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ownerBoss } from './builders/jobs.js';
import { type FreshDatabase, freshDatabase } from './helpers/databases.js';

// add-jobs-panel task 1.3 (design D2 · risk "A pg-boss upgrade renames completed_on or a state") — real
// pg-boss 12.37.0: a retried attempt leaves `completed_on` empty (state `retry`), the last failed attempt
// sets it (state `failed`), a success is `completed`. `Jobs.status` reads exactly these column and state
// names, so an upgrade that renames one fails here and not on the panel.
let db: FreshDatabase;
let boss: PgBoss;

beforeAll(async () => {
  db = await freshDatabase();
  boss = await ownerBoss(db.ownerUrl);
});
afterAll(async () => {
  await boss.stop({ graceful: false });
  await db.drop();
});

interface Row {
  state: string;
  completed_on: Date | null;
  retry_count: number;
  retry_limit: number;
}

async function rowOf(id: string): Promise<Row> {
  const { rows } = await boss
    .getDb()
    .executeSql(
      `SELECT state, completed_on, retry_count, retry_limit FROM pgboss.job WHERE id = $1`,
      [id],
    );
  return rows[0] as Row;
}

async function until(id: string, done: (row: Row) => boolean): Promise<Row> {
  const end = Date.now() + 30_000;
  for (;;) {
    const row = await rowOf(id);
    if (done(row)) return row;
    if (Date.now() > end) throw new Error(`job ${id} stayed ${row.state}`);
    await new Promise((resume) => setTimeout(resume, 100));
  }
}

describe('add-jobs-panel · the pg-boss states the panel reads', () => {
  it('Scenario: a failing handler is retry with no completed_on, then failed with it', async () => {
    await boss.createQueue('test.fails', { retryLimit: 1, retryDelay: 2 });
    let attempts = 0;
    await boss.work('test.fails', { pollingIntervalSeconds: 0.5 }, () => {
      attempts += 1;
      return Promise.reject(new Error('always fails'));
    });
    const id = await boss.send('test.fails', {});
    if (id === null) throw new Error('send returned no job id');

    const retrying = await until(id, (row) => row.state === 'retry');
    expect(retrying.completed_on).toBeNull();
    expect(retrying.retry_limit).toBe(1);

    const failed = await until(id, (row) => row.state === 'failed');
    expect(failed.completed_on).toBeInstanceOf(Date);
    expect(failed.retry_count).toBe(1);
    expect(attempts).toBe(2);
  });

  it('Scenario: a succeeding job is completed with completed_on set', async () => {
    await boss.createQueue('test.succeeds');
    await boss.work('test.succeeds', { pollingIntervalSeconds: 0.5 }, () => Promise.resolve());
    const id = await boss.send('test.succeeds', {});
    if (id === null) throw new Error('send returned no job id');
    const done = await until(id, (row) => row.state === 'completed');
    expect(done.completed_on).toBeInstanceOf(Date);
  });
});
