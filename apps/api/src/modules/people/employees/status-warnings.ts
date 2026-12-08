import { Injectable } from '@nestjs/common';
import type { WarningDto } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The registry of the warnings an employee write answers with (add-employee-management design D1 / D7).
// A module that owns the data registers a provider at start-up, so people imports none of them. Two
// contexts exist: P1.EMP.08 (an assignment ends) and P1.EMP.05 (a status change); a provider tells them
// apart with `isAssignmentEnd` and answers `[]` for a context it has nothing to say about.

/** P1.EMP.08: the assignment of `branch_id` ends on `after`; warn about what comes later. */
export interface AssignmentEndContext {
  readonly employee_id: string;
  readonly branch_id: string;
  /** The `effective_to` date (Myanmar calendar date): the entries are the ones after it. */
  readonly after: string;
}

/** P1.EMP.05: the employee's status was set to `status` (0, 1, 2 or 3) as of `effective_date` at `now`. */
export interface StatusChangeContext {
  readonly employee_id: string;
  readonly status: number;
  /** The date the assignments end (Myanmar calendar date). */
  readonly effective_date: string;
  /** The moment of the request: a later booking starts strictly after it. */
  readonly now: Date;
}

export type StatusWarningContext = AssignmentEndContext | StatusChangeContext;

export const isAssignmentEnd = (ctx: StatusWarningContext): ctx is AssignmentEndContext =>
  'after' in ctx;

export type StatusWarningProvider = (tx: Tx, ctx: StatusWarningContext) => Promise<WarningDto[]>;

@Injectable()
export class StatusWarnings {
  private readonly providers: StatusWarningProvider[] = [];

  register(provider: StatusWarningProvider): void {
    this.providers.push(provider);
  }

  /** The warnings of every provider, one statement at a time (CG-TS-07), in registration order. */
  async collect(tx: Tx, ctx: StatusWarningContext): Promise<WarningDto[]> {
    const all: WarningDto[] = [];
    for (const provider of this.providers) all.push(...(await provider(tx, ctx)));
    return all;
  }
}
