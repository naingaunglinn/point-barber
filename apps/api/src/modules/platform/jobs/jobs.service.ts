import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  type JobWithMetadata,
  PgBoss,
  type SendOptions,
  type WorkOptions,
  fromPrisma,
} from 'pg-boss';
import { JOB_CATALOGUE, isJobName } from '@point/shared';
import type { Logger } from 'pino';

import { AppConfig } from '../../../common/config/config.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { LOGGER } from '../../../common/logging/logger.js';
import { ErrorReporter } from '../../../common/observability/error-reporter.js';

// Background jobs on pg-boss (ADR-002 · add-foundation-auth-access design D3 · D9). The one folder
// that imports pg-boss (CG-ARCH-08). Schema `pgboss` and the queues are created by the owner-role
// step of db/scripts/migrate.mjs; the API starts pg-boss with schema creation and migration off, as
// role point_app. A job is sent inside the caller's transaction — `send(tx, …)` binds pg-boss's
// `db` executor to the Prisma transaction — so a rolled-back transaction leaves no job. The workers
// run in this process when JOBS_IN_API=true (the default), and stop with it. A job whose last retry
// throws is reported as a defect, tagged with its queue (add-staging-deploy D9 · CG-OBS-04).

/** The attempt a handler runs: `retry_count` 0 is the first; `retry_count = retry_limit` the last. */
export interface JobAttempt {
  readonly id: string;
  readonly retry_count: number;
  readonly retry_limit: number;
}

/** A handler may return an object; pg-boss stores it as the job's `output` (add-jobs-panel D2). */
export type JobHandler<T> = (data: T, job: JobAttempt) => Promise<void | object>;
export type JobSendOptions = Omit<SendOptions, 'db'>;

/** What an observer of a dead letter is told: the queue, the job and its retry limit (design D9). */
export interface DeadLetterInfo {
  readonly queue: string;
  readonly job_id: string;
  readonly retry_limit: number;
}
export type DeadLetterObserver = (info: DeadLetterInfo) => Promise<void>;

export const PGBOSS_SCHEMA = 'pgboss';

/** One queue's state for the jobs panel (`Jobs.status`); a time is null when no such job exists. */
export interface JobStatus {
  readonly name: string;
  readonly last_success_at: Date | null;
  readonly last_failure_at: Date | null;
  readonly failures_24h: number;
  readonly queued: number;
}

interface JobStatusRow {
  readonly name: string;
  readonly last_success: Date | null;
  readonly last_failure: Date | null;
  readonly failures_24h: string | number;
  readonly queued: string | number;
}

interface Registration {
  readonly name: string;
  readonly handler: JobHandler<never>;
  readonly options: WorkOptions;
}

@Injectable()
export class Jobs implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly boss: PgBoss;
  private readonly registrations: Registration[] = [];
  private readonly deadLetterObservers: DeadLetterObserver[] = [];
  private readonly atStart: { name: string; data: object; options: JobSendOptions }[] = [];
  private readonly schedules: {
    name: string;
    cron: string;
    data: object;
    key: string | undefined;
  }[] = [];
  private started = false;

  constructor(
    private readonly config: AppConfig,
    private readonly reporter: ErrorReporter,
    @Inject(LOGGER) private readonly log: Logger,
  ) {
    const workers = config.env.JOBS_IN_API;
    this.boss = new PgBoss({
      connectionString: config.env.DATABASE_URL,
      schema: PGBOSS_SCHEMA,
      max: 4,
      migrate: false,
      createSchema: false,
      // Maintenance (expiry, deletion) and cron run where the workers run.
      supervise: workers,
      schedule: workers,
    });
    // pg-boss reports problems as events; an unhandled 'error' event would end the process.
    this.boss.on('error', (err) => this.log.error({ err }, 'pg-boss error'));
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.boss.start();
    if ((await this.boss.schemaVersion()) === null) {
      throw new Error(
        `pg-boss schema ${PGBOSS_SCHEMA} is missing — run node db/scripts/migrate.mjs first`,
      );
    }
    this.started = true;
    for (const registration of this.registrations) await this.startWorker(registration);
    for (const { name, data, options } of this.atStart) await this.boss.send(name, data, options);
    // Cron runs where the workers run (ADR-002); Myanmar Time.
    if (this.config.env.JOBS_IN_API) {
      for (const { name, cron, data, key } of this.schedules) {
        await this.boss.schedule(
          name,
          cron,
          data,
          key === undefined ? { tz: 'Asia/Yangon' } : { tz: 'Asia/Yangon', key },
        );
      }
    }
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.started) await this.boss.stop({ graceful: true, timeout: 10_000 });
  }

  /** Queues a job in the caller's transaction (design D3): no job exists if `tx` rolls back. */
  async send<T extends object>(
    tx: Tx,
    name: string,
    data: T,
    options: JobSendOptions = {},
  ): Promise<string | null> {
    return this.boss.send(name, data, { ...options, db: fromPrisma(tx) });
  }

  /**
   * Queues a job once pg-boss has started, at every API start (`sync.code_tables` — ADR-002). Not
   * part of a business transaction, so no `tx`.
   */
  sendAtStart<T extends object>(name: string, data: T, options: JobSendOptions = {}): void {
    this.atStart.push({ name, data, options });
  }

  /**
   * A recurring job on a cron pattern (`auth.cleanup` hourly — ADR-002); set at start-up. A name or a cron
   * outside JOB_CATALOGUE throws here, so a drifting cron stops the first start (add-jobs-panel D1). A queue with
   * a second cron (`attendance.detect_exceptions` — design D6) gives each schedule its own `key` and its `data`.
   */
  schedule(
    name: string,
    cron: string,
    options: { readonly data?: object; readonly key?: string } = {},
  ): void {
    if (!isJobName(name) || !JOB_CATALOGUE[name].cron.includes(cron)) {
      throw new Error(`schedule: ${name} ${cron} is not in the job catalogue (JOB_CATALOGUE)`);
    }
    this.schedules.push({ name, cron, data: options.data ?? {}, key: options.key });
  }

  /**
   * Calls `observer` once for each job that fails its last attempt, after the error report (add-notifications-inbox
   * design D9). An observer that throws is logged; it never replaces the job's own error.
   */
  onDeadLetter(observer: DeadLetterObserver): void {
    this.deadLetterObservers.push(observer);
  }

  /**
   * Handles a queue in this process when JOBS_IN_API=true; each job's data reaches `handler`. A queue outside
   * JOB_CATALOGUE (the 18 queues of the ADR-002 table, each with its dead-letter flag) throws here, at start
   * (add-notifications-inbox design D9).
   */
  register<T>(name: string, handler: JobHandler<T>, options: WorkOptions = {}): void {
    if (!isJobName(name)) {
      throw new Error(`register: ${name} is not in the job catalogue (JOB_CATALOGUE, ADR-002)`);
    }
    const registration: Registration = {
      name,
      handler: handler as JobHandler<never>,
      options,
    };
    this.registrations.push(registration);
    if (this.started) {
      this.startWorker(registration).catch((err: unknown) => {
        this.log.error({ err, queue: name }, 'job worker failed to start');
      });
    }
  }

  /**
   * Per queue: the latest finish of a `completed` and of a `failed` job, the dead letters finished since
   * `now − 24 h` (the limit counts) and the jobs waiting (`created`, `retry`) — add-jobs-panel D2. `now` is
   * the injected clock's, never the database's. A name with no job is absent from the answer.
   */
  async status(names: readonly string[], now: Date): Promise<JobStatus[]> {
    const since = new Date(now.getTime() - 24 * 3_600_000);
    const result = await this.boss.getDb().executeSql(
      `SELECT name,
              max(completed_on) FILTER (WHERE state = 'completed')            AS last_success,
              max(completed_on) FILTER (WHERE state = 'failed')               AS last_failure,
              count(*) FILTER (WHERE state = 'failed' AND completed_on >= $2) AS failures_24h,
              count(*) FILTER (WHERE state IN ('created', 'retry'))           AS queued
       FROM ${PGBOSS_SCHEMA}.job WHERE name = ANY($1) GROUP BY name`,
      [[...names], since],
    );
    return (result.rows as JobStatusRow[]).map((row) => ({
      name: row.name,
      last_success_at: row.last_success,
      last_failure_at: row.last_failure,
      failures_24h: Number(row.failures_24h),
      queued: Number(row.queued),
    }));
  }

  /**
   * The keys among `keys` that a job of `queue` holds and has not finished: states `created`, `retry` and
   * `active` (add-data-import design D6). An empty list asks nothing. A hit means "already queued", so a
   * second request answers from the state it finds.
   */
  async openSingletons(queue: string, keys: readonly string[]): Promise<ReadonlySet<string>> {
    if (keys.length === 0) return new Set();
    const result = await this.boss.getDb().executeSql(
      `SELECT DISTINCT singleton_key FROM ${PGBOSS_SCHEMA}.job
       WHERE name = $1 AND singleton_key = ANY($2) AND state IN ('created', 'retry', 'active')`,
      [queue, [...keys]],
    );
    return new Set((result.rows as { singleton_key: string }[]).map((row) => row.singleton_key));
  }

  /**
   * How many jobs of `name` were created at or after `since`, whatever their state (the daily e-mail
   * limit, ADR-007). Read inside the caller's transaction.
   */
  async countCreatedSince(tx: Tx, name: string, since: Date): Promise<number> {
    const result = await fromPrisma(tx).executeSql(
      `SELECT count(*) AS n FROM ${PGBOSS_SCHEMA}.job WHERE name = $1 AND created_on >= $2::timestamptz`,
      [name, since],
    );
    return Number((result.rows as { n: string | number }[])[0]?.n ?? 0);
  }

  private async startWorker({ name, handler, options }: Registration): Promise<void> {
    if (!this.config.env.JOBS_IN_API) return;
    await this.boss.work<never>(
      name,
      { ...options, batchSize: 1, includeMetadata: true },
      async ([job]) => {
        if (job === undefined) return;
        // `includeMetadata` adds the retry limit; the spread options hide that from the overload.
        const { id, data, retryCount, retryLimit } = job as JobWithMetadata<never>;
        try {
          return await handler(data, { id, retry_count: retryCount, retry_limit: retryLimit });
        } catch (error) {
          // pg-boss retries the job until retryCount reaches retryLimit; only that last failure is a
          // defect — an earlier one may still succeed (a mail server back after a minute).
          if (retryCount >= retryLimit) {
            this.reporter.capture(error, { job: name });
            await this.tellDeadLetter({ queue: name, job_id: id, retry_limit: retryLimit });
          }
          throw error;
        }
      },
    );
  }

  private async tellDeadLetter(info: DeadLetterInfo): Promise<void> {
    for (const observer of this.deadLetterObservers) {
      try {
        await observer(info);
      } catch (err) {
        this.log.error(
          { err, queue: info.queue, job_id: info.job_id },
          'dead-letter observer failed',
        );
      }
    }
  }
}
