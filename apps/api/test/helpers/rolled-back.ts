import type { Tx, TransactionRunner } from '../../src/common/database/transaction-runner.js';

// Runs `work` inside a transaction of the runner and rolls it back (add-pnl design D10): a scenario that changes the
// base story — an OPEN sale, a refund at midnight, a reopened run — writes its rows and reads its answer inside one
// transaction, so the next scenario starts from the same rows and no row is ever deleted (CG-TEST-09). A failure of
// `work`, an assertion included, reaches the caller unchanged.

class Rollback extends Error {
  constructor() {
    super('rolled back');
  }
}

export async function rolledBack<T>(
  run: TransactionRunner['run'],
  work: (tx: Tx) => Promise<T>,
): Promise<T> {
  let result: { value: T } | undefined;
  try {
    await run(async (tx) => {
      result = { value: await work(tx) };
      throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
  }
  if (result === undefined) throw new Error('rolledBack: the work did not finish');
  return result.value;
}
