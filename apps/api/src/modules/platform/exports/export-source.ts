import { Injectable } from '@nestjs/common';
import type { ExportFormat, ExportKind } from '@point/shared';

import type { Scope } from '../../../common/access/grant-set.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import type {
  TabularCell,
  TabularColumn,
  TabularColumnType,
  TabularRow,
} from '../files/tabular-writer.js';

// The port of one exportable list or report and the registry that holds them (add-data-export design D1 ·
// P8-RULE-08 · ADR-001 rule 1 · CG-ARCH-08). The module that owns a list writes one small adapter that
// calls only its own list query and registers it in `onModuleInit`; `platform` never imports a business
// module. A key nobody registered answers 400 `validation`, which is how the lists of other changes are
// switched on one by one (owner EX2).

export type ExportColumnType = TabularColumnType;
export type ExportColumn = TabularColumn;
export type ExportCell = TabularCell;
export type ExportRow = TabularRow;

export type ExportLanguage = 1 | 2;

/** The kinds a source serves: 1 REPORT or 2 LIST (`ExportKind`); a poster has no source. */
export type ExportSourceKind = typeof ExportKind.REPORT | typeof ExportKind.LIST;

export interface ExportSource<Q = unknown> {
  readonly kind: ExportSourceKind;
  /** The key of the P8-RULE-08 table, e.g. `customers`. */
  readonly key: string;
  /**
   * The module whose `view⁺` codes the screen needs (`customer`, `booking`, `stock` …); its scope is the
   * scope of the export (D2). A report names its own code in `code` instead.
   */
  readonly module: string;
  /** The code of a report, in place of `<module>.view`. */
  readonly code?: string;
  /** The formats this key allows; every format when absent. */
  readonly formats?: readonly ExportFormat[];
  /** The screen's own Zod schema over `query`; a failure is 400 `validation`. */
  parseQuery(raw: unknown): Q;
  /** The range the file name shows, or null for the business date of the request (design D8). */
  rangeOf(query: Q): { from: string; to: string } | null;
  count(tx: Tx, query: Q, scope: Scope): Promise<number>;
  /** Keyset pages of `EXPORT_PAGE_ROWS` in the screen's order. */
  pages(tx: Tx, query: Q, scope: Scope, language: ExportLanguage): AsyncIterable<ExportRow[]>;
  columns(language: ExportLanguage): ExportColumn[];
  /** The filters in words, for the PDF summary. */
  summary(query: Q, language: ExportLanguage): string[];
}

/** The sources of the build, found by `kind` and `key`. */
@Injectable()
export class ExportSources {
  private readonly entries = new Map<string, ExportSource>();
  private frozen = false;

  register<Q>(source: ExportSource<Q>): void {
    const name = `kind ${source.kind} ${source.key}`;
    if (this.frozen) throw new Error(`ExportSources: ${name} is registered after start-up`);
    if (this.entries.has(identity(source.kind, source.key))) {
      throw new Error(`ExportSources: ${name} is registered twice`);
    }
    this.entries.set(identity(source.kind, source.key), source as ExportSource);
  }

  find(kind: ExportSourceKind, key: string): ExportSource | undefined {
    return this.entries.get(identity(kind, key));
  }

  /** After this no registration is accepted (run at `onApplicationBootstrap`). */
  freeze(): void {
    this.frozen = true;
  }
}

const identity = (kind: ExportSourceKind, key: string): string => `${kind}:${key}`;
