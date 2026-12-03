import type { PrismaService } from '../../src/common/database/prisma.service.js';

// A writer is proven to take an advisory lock by holding the lock itself, sending the request, and seeing the
// request wait on it (pg_locks `granted = false`) and finish only after the lock is released. Used where the DB
// would otherwise decide a race through an EXCLUDE constraint: two overlapping inserts in flight can end one
// of them with 40P01 (deadlock detected, a 500) instead of the constraint's 23P01 (CG-DB-08).

const WAIT_STEP_MS = 25;
const WAIT_LIMIT_MS = 10_000;

const waiters = (prisma: PrismaService) =>
  prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pg_locks
    WHERE locktype = 'advisory' AND NOT granted
      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`;

/**
 * Holds `pg_advisory_xact_lock(hashtextextended(key, 0))` in one transaction, starts `send`, waits until a
 * backend waits for an advisory lock, then commits the holder and returns the request's answer. It fails
 * when the request answers before the lock is released, which means the writer does not take that key.
 */
export async function answerAfterLockHeld<T>(
  prisma: PrismaService,
  key: string,
  send: () => Promise<T>,
): Promise<T> {
  let answer: Promise<T> | undefined;
  let answeredEarly = false;
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
      answer = send();
      answer.then(
        () => (answeredEarly = true),
        () => (answeredEarly = true),
      );
      for (let waited = 0; waited < WAIT_LIMIT_MS; waited += WAIT_STEP_MS) {
        if (answeredEarly) throw new Error(`the request did not wait for the lock '${key}'`);
        const [row] = await waiters(prisma);
        if ((row?.n ?? 0) > 0) return;
        await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
      }
      throw new Error(`no backend waited for the lock '${key}'`);
    },
    { timeout: WAIT_LIMIT_MS + 5_000 },
  );
  if (answer === undefined) throw new Error('the request was never sent');
  return answer;
}
