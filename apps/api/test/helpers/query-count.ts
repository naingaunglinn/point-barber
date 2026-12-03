import { expect } from 'vitest';

import { statementsOf } from './statements.js';

// `expectQueryCount` (coding guideline §24 · CG-DB-09) — the integration helper `add-ci-checks` (#84) will
// import; `add-availability-lookup` task 4.4 adds it because `main` has only `statementsOf`. It counts every
// SQL statement the application sends while `work` runs and fails when there are more than `max`. Call the
// function under test with the Prisma client itself (not inside a `TransactionRunner` run), so that BEGIN,
// COMMIT and the `set_config` of the runner are not counted.

/** Runs `work`, expects at most `max` statements, and returns the count with the SQL for a failure message. */
export async function expectQueryCount(
  work: () => Promise<unknown>,
  max: number,
): Promise<{ readonly count: number; readonly sql: readonly string[] }> {
  const sql = await statementsOf(work);
  expect(sql.length, `statements sent:\n${sql.join('\n')}`).toBeLessThanOrEqual(max);
  return { count: sql.length, sql };
}
