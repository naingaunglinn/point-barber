import { Injectable } from '@nestjs/common';
import { type ExportCreate, ErrorCode, ExportKind, FieldIssueCode } from '@point/shared';

import type { GrantSet, Scope } from '../../../common/access/grant-set.js';
import { reaches } from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { type ExportSource, ExportSources } from './export-source.js';

// The export policy of P8.EXP.01 (add-data-export design D2 · P8-RULE-08 · P8-RULE-01 · API-PERM-02 ·
// API-PERM-03): the code the request needs comes from `kind` and `key`. It is the first statement of the
// handler and runs before any row is counted or read.
//
// The answers come in the order of the spec, so a caller without `data.export` never learns which keys
// exist: (1) 400 for the shape of the body, done by `exportCreateSchema` before the policy; (2) 403 for
// `data.export` (list, report) or for the poster's code; (3) 400 for a `key` no source registered or a
// `format` the key does not allow; (4) 403 for the source's read code; (5) 403 `out_of_scope` for a poster
// branch outside the grant. `data.export` only gates: the scope of a list or report is the source's.

/** The module whose `view⁺` codes a poster needs (AD-QR-01 · AD-QR-02 — neither poster needs `data.export`). */
const POSTER_MODULES = {
  [ExportKind.BOOKING_QR_POSTER]: 'website',
  [ExportKind.ATTENDANCE_QR_POSTER]: 'attendance_qr',
} as const satisfies Partial<Record<ExportKind, string>>;

export type ExportAccess =
  | { readonly kind: 'poster'; readonly module: string; readonly branch_id: string }
  | { readonly kind: 'source'; readonly source: ExportSource; readonly scope: Scope };

const forbidden = (required: string): ProblemException =>
  new ProblemException(ErrorCode.FORBIDDEN, 403, { context: { required } });

const invalid = (field: string): ProblemException =>
  new ProblemException(ErrorCode.VALIDATION, 400, {
    errors: [{ field, code: FieldIssueCode.INVALID_VALUE }],
  });

@Injectable()
export class ExportPolicy {
  constructor(private readonly sources: ExportSources) {}

  /** Throws the refusal, or returns what the export may read: a poster's branch, or a source and its scope. */
  check(body: ExportCreate, grants: GrantSet): ExportAccess {
    if (
      body.kind === ExportKind.BOOKING_QR_POSTER ||
      body.kind === ExportKind.ATTENDANCE_QR_POSTER
    ) {
      return this.checkPoster(body.kind, body.branch_id, grants);
    }
    if (!grants.has('data.export')) throw forbidden('data.export');
    const source = this.sources.find(body.kind, body.key ?? '');
    if (source === undefined) throw invalid('key');
    if (source.formats !== undefined && !source.formats.includes(body.format)) {
      throw invalid('format');
    }
    // The source screen's own read right: a report's code, else `<module>.view⁺` (any code of the module).
    const holds = source.code === undefined ? grants.anyOf(source.module) : grants.has(source.code);
    if (!holds) throw forbidden(source.code ?? `${source.module}.view`);
    return { kind: 'source', source, scope: grants.branchesOfModule(source.module) };
  }

  private checkPoster(
    kind: keyof typeof POSTER_MODULES,
    branchId: string | undefined,
    grants: GrantSet,
  ): ExportAccess {
    const module = POSTER_MODULES[kind];
    if (!grants.anyOf(module)) throw forbidden(`${module}.view`);
    // The schema makes `branch_id` a required member of a poster; a caller that skipped it is a bug here.
    if (branchId === undefined) throw invalid('branch_id');
    if (!reaches(grants.branchesOfModule(module), branchId)) {
      throw new ProblemException(ErrorCode.OUT_OF_SCOPE, 403);
    }
    return { kind: 'poster', module, branch_id: branchId };
  }
}
