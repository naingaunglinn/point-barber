import { Injectable } from '@nestjs/common';
import type { WarningDto } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';

// The registry of the warnings an employee write answers with (add-employee-management design D1 / D7).
// A module that owns the data registers a provider at start-up, so people imports none of them. Only the
// context of P1.EMP.08 exists so far — the later groups extend `StatusWarningContext` for P1.EMP.05.

/** P1.EMP.08: the assignment of `branch_id` ends on `after`; warn about what comes later. */
export interface StatusWarningContext {
  readonly employee_id: string;
  readonly branch_id: string;
  /** The `effective_to` date (Myanmar calendar date): the entries are the ones after it. */
  readonly after: string;
}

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
