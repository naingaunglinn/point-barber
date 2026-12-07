import { Injectable } from '@nestjs/common';
import { ErrorCode, REPORT_STATEMENT_TIMEOUT_MS } from '@point/shared';

import { Prisma } from '../../generated/prisma/client.js';
import { DomainEvents } from '../events/domain-events.js';
import { ProblemException } from '../http/problem.exception.js';
import { RequestContext } from '../http/request-context.js';
import { TX_MAX_WAIT_MS, TX_TIMEOUT_MS } from '../limits.js';
import { sqlStateOf } from './errors.js';
import { PrismaService } from './prisma.service.js';
import { TransactionScope } from './transaction-scope.js';

export type Tx = Prisma.TransactionClient;

/** SQLSTATE `query_canceled` — what `statement_timeout` raises (add-reports-sales design D3). */
const QUERY_CANCELED = '57014';

export interface RunOptions {
  /** The transaction bound in milliseconds; `TX_TIMEOUT_MS` by default (add-data-import design D6: a confirm). */
  readonly timeout_ms?: number;
}

export interface SnapshotOptions {
  /** The `statement_timeout` of the snapshot in milliseconds; the report limit of ADR-015 decision 1 by default. */
  readonly timeoutMs?: number;
}

/** A raw-SQL query piece one module's repository hands another's (add-customer-management design D3). */
export type SqlPiece = Prisma.Sql;

// One transaction per business action, opened by the service (CG-DB-03 · API-AUD-01 · design
// D4.8 · add-foundation-auth-access D3). Its first statement sets app.user_id, app.session_id and
// app.request_id for this transaction only (`set_config(…, true)`, the parameterised SET LOCAL), so
// the audit triggers know the caller; before sign-in user and session are '' (the Part 8 trigger
// reads '' as NULL). A throw rolls back. The audit rows the work emitted are written as its last
// statements (design D12); the in-process events it collected are delivered after commit and
// dropped on a rollback. A run() inside a run() is refused: it would be a second transaction on
// another connection, not part of the first.
@Injectable()
export class TransactionRunner {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: DomainEvents,
  ) {}

  async run<T>(work: (tx: Tx) => Promise<T>, options: RunOptions = {}): Promise<T> {
    if (TransactionScope.current() !== undefined) {
      throw new Error('TransactionRunner.run called while already inside TransactionRunner.run');
    }
    const scope = TransactionScope.create();
    const result = await TransactionScope.run(scope, () =>
      this.prisma.$transaction(
        async (tx) => {
          scope.tx = tx;
          const ctx = RequestContext.current();
          await tx.$queryRaw`SELECT set_config('app.user_id', ${ctx?.user_id ?? ''}, true),
                                    set_config('app.session_id', ${ctx?.session_id ?? ''}, true),
                                    set_config('app.request_id', ${ctx?.request_id ?? ''}, true)`;
          const value = await work(tx);
          const rows = scope.audit.splice(0);
          if (rows.length > 0) {
            await tx.audit_events.createMany({
              // The data is plain JSON: the audit writer builds it from objects without secrets.
              data: rows.map((row) => ({
                ...row,
                before_data: (row.before_data as Prisma.InputJsonObject | null) ?? Prisma.DbNull,
                after_data: (row.after_data as Prisma.InputJsonObject | null) ?? Prisma.DbNull,
              })),
            });
          }
          return value;
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: TX_MAX_WAIT_MS,
          timeout: options.timeout_ms ?? TX_TIMEOUT_MS,
        },
      ),
    );
    this.events.deliver(scope.events);
    return result;
  }

  /**
   * A READ ONLY, REPEATABLE READ transaction for one long consistent read (add-jobs-panel design D7 — the
   * weekly integrity check): every statement sees the same snapshot and none can write. `statementTimeoutMs`
   * bounds each statement; a timeout throws.
   */
  runSnapshot<T>(work: (tx: Tx) => Promise<T>, statementTimeoutMs: number): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL transaction_read_only = on`;
        await tx.$queryRaw`SELECT set_config('statement_timeout', ${`${statementTimeoutMs}ms`}, true)`;
        return work(tx);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        maxWait: TX_MAX_WAIT_MS,
        timeout: statementTimeoutMs + TX_TIMEOUT_MS,
      },
    );
  }

  /**
   * A read-only snapshot for a report (add-reports-sales design D3 · ADR-015 decision 1 · API-IDEM-06): one
   * `REPEATABLE READ READ ONLY` transaction in which every statement sees the same data, with
   * `statement_timeout` set for it alone. A statement the timeout cancels (SQLSTATE 57014) answers 422
   * `report_timeout`. It writes nothing — no audit row, no event — and, like `run`, refuses a call made inside
   * another transaction.
   */
  async snapshot<T>(work: (tx: Tx) => Promise<T>, options: SnapshotOptions = {}): Promise<T> {
    if (TransactionScope.current() !== undefined) {
      throw new Error(
        'TransactionRunner.snapshot called while already inside TransactionRunner.run',
      );
    }
    const timeoutMs = options.timeoutMs ?? REPORT_STATEMENT_TIMEOUT_MS;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // READ ONLY must come before the first query of the transaction; the timeout is local to it.
          await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
          await tx.$queryRaw`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
          return work(tx);
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
          maxWait: TX_MAX_WAIT_MS,
          timeout: timeoutMs + TX_MAX_WAIT_MS,
        },
      );
    } catch (error) {
      if (sqlStateOf(error) === QUERY_CANCELED) {
        throw new ProblemException(ErrorCode.REPORT_TIMEOUT, 422);
      }
      throw error;
    }
  }
}
