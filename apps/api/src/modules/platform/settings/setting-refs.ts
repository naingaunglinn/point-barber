import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { ErrorCode, SETTINGS, type SettingEntry } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';

// The port of the `ref:<table>` setting types (add-product-lines design D1 / D10 · P1-RULE-08 · PL4 ★): a
// key whose value is the id of a row in another module's table (`ref:stock_adjustment_reasons`) is stored
// only when that row passes its owner's check. `platform` never imports the owner (ADR-001 rule 1 —
// the pattern of `CompanyOfSettings`): the owner registers `check` in its `onModuleInit`, and the write
// and the reset of the key call it inside their transaction, before the settings row is touched. A check
// returns false for an id that is no row, or a row that may not be chosen (a disabled reason); it takes the
// row `FOR SHARE` so the owner's own write (a disable — `FOR UPDATE`) waits until the value is stored.

const REF_PREFIX = 'ref:';

/** The table a `ref:<table>` type names; null for any other type. */
export function refTableOf(type: string): string | null {
  return type.startsWith(REF_PREFIX) ? type.slice(REF_PREFIX.length) : null;
}

export type RefCheck = (tx: Tx, id: string) => Promise<boolean>;

interface Registered {
  readonly check: RefCheck;
  /** The field code of the 400 `validation` a refusal answers with (`reason_inactive`). */
  readonly issueCode: string;
}

@Injectable()
export class SettingRefs implements OnApplicationBootstrap {
  private readonly checks = new Map<string, Registered>();

  /** Called once by the owning module at start-up. */
  register(table: string, check: RefCheck, issueCode: string): void {
    if (this.checks.has(table)) throw new Error(`SettingRefs: ${table} is registered twice`);
    this.checks.set(table, { check, issueCode });
  }

  /**
   * A `ref:<table>` type in settings.json without a registered check is a programming error: the build
   * does not start (design D10). Runs after every module's onModuleInit.
   */
  onApplicationBootstrap(): void {
    this.assertComplete();
  }

  assertComplete(): void {
    for (const entry of SETTINGS) {
      const table = refTableOf(entry.type);
      if (table !== null && !this.checks.has(table)) {
        throw new Error(
          `SettingRefs: no check for ${entry.key} (${entry.type}) — its module is not loaded`,
        );
      }
    }
  }

  /**
   * The check of an entry's value inside `tx`: nothing for a type that is no `ref:`, else the owner's
   * check; a refusal is 400 `validation` with `errors[0]` = `{ field: "value", code: <issue code> }`.
   * `value` is the parsed value (a UUID).
   */
  async assertAllowed(tx: Tx, entry: Pick<SettingEntry, 'type'>, value: unknown): Promise<void> {
    const table = refTableOf(entry.type);
    if (table === null) return;
    const registered = this.checks.get(table);
    if (registered === undefined) throw new Error(`SettingRefs: no check for ${table}`);
    if (typeof value === 'string' && (await registered.check(tx, value))) return;
    throw new ProblemException(ErrorCode.VALIDATION, 400, {
      errors: [{ field: 'value', code: registered.issueCode }],
    });
  }
}
