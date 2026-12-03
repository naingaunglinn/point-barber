import { FIXTURE_IDS } from '@point/shared/testing';
import { PgBoss } from 'pg-boss';

import type { PrismaService } from '../../src/common/database/prisma.service.js';

// add-jobs-panel design D11: rows written straight into pgboss.job with the owner connection, so that
// `completed_on` and `state` are exactly the scenario's (pg-boss's API cannot back-date a finish). The
// owner role creates the queue (and its partition) first, as db/scripts/migrate.mjs does. Test data only.

export type JobState = 'created' | 'retry' | 'active' | 'completed' | 'cancelled' | 'failed';

/** pg-boss as the owner role on a fresh database: queues can be created, no workers, no cron. */
export async function ownerBoss(ownerUrl: string): Promise<PgBoss> {
  const boss = new PgBoss({
    connectionString: ownerUrl,
    schema: 'pgboss',
    max: 2,
    migrate: false,
    createSchema: false,
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => undefined);
  await boss.start();
  return boss;
}

export interface JobRowOptions {
  readonly id?: string;
  readonly completedOn?: Date;
  readonly startAfter?: Date;
  readonly data?: object;
  readonly singletonKey?: string;
  readonly output?: object;
}

/** One job of `name` in `state`; the queue is created when it does not exist yet. */
export async function jobRow(
  boss: PgBoss,
  name: string,
  state: JobState,
  options: JobRowOptions = {},
): Promise<void> {
  if ((await boss.getQueue(name)) === null) await boss.createQueue(name);
  await boss.getDb().executeSql(
    `INSERT INTO pgboss.job (id, name, state, data, output, start_after, completed_on, singleton_key)
     VALUES (COALESCE($1::uuid, gen_random_uuid()), $2, $3::pgboss.job_state, $4::jsonb, $5::jsonb,
             COALESCE($6::timestamptz, now()), $7::timestamptz, $8)`,
    [
      options.id ?? null,
      name,
      state,
      options.data === undefined ? null : JSON.stringify(options.data),
      options.output === undefined ? null : JSON.stringify(options.output),
      options.startAfter ?? null,
      options.completedOn ?? null,
      options.singletonKey ?? null,
    ],
  );
}

/** backup_runs.kind: 1 DAILY, 2 WEEKLY, 3 RESTORE_TEST, 4 RESTORE; status: 1 RUNNING, 2 SUCCESS, 3 FAILED. */
export async function backupRun(
  prisma: PrismaService,
  kind: 1 | 2 | 3 | 4,
  status: 1 | 2 | 3,
  finishedAt: Date | null,
  startedAt: Date = finishedAt === null
    ? new Date('2026-10-05T11:00:00+06:30')
    : new Date(finishedAt.getTime() - 300_000),
): Promise<void> {
  await prisma.backup_runs.create({
    data: {
      id: crypto.randomUUID(),
      kind,
      status,
      started_at: startedAt,
      finished_at: finishedAt,
      ...(status === 3 ? { error_message: 'scenario failure' } : {}),
      // backup_runs_restore_chk: a RESTORE names the user and the reason.
      ...(kind === 4
        ? { performed_by_user_id: FIXTURE_IDS.users.E001, reason: 'scenario restore' }
        : {}),
    },
  });
}
