import { Injectable } from '@nestjs/common';
import { ErrorCode } from '@point/shared';

import { reaches } from '../../../common/access/grant-set.js';
import { Clock } from '../../../common/clock/clock.js';
import { TransactionRunner, type Tx } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import { Audit } from '../audit/audit.service.js';
import {
  type AttachmentRow,
  AttachmentsRepository,
  STAGING_ENTITY,
} from '../repositories/attachments.repository.js';
import { type AttachmentDto, toAttachment } from './attachment-dto.js';
import {
  AttachmentPolicies,
  type PolicyCaller,
  type PolicyDecision,
  SingleImageFields,
} from './attachment-registries.js';
import { UploaderNames } from './uploader-names.js';

// P8.ATT.05 — remove (add-attachments-upload design D7 / D8 · P8-RULE-03 · API-ERR-02 · API-IDEM-06 · CG-SEC-10).
// The transaction opens with `SELECT … FOR UPDATE` on the row and every check and the update run after it, so a
// `link` that commits at the same moment cannot be overtaken by a removal checked against the old state. Order:
// a registered policy's own `remove` error first (add-employee-documents: 403 `company_scope_required`), then
// 404 (the caller may not read it — also a deleted row, so another user's file is not revealed), 200 for a row
// already deleted, 403 for a system file or a policy that gives no remove right, 400 `reason_required`, 409
// `attachment_in_use` for the current file of a single-image field, and last the soft delete with one
// `attachment.remove` audit row (and the policy's own `audit.remove` entry beside it — owner OC3 = B).

export const ATTACHMENT_REMOVE = 'attachment.remove';

/** The audit actions P8.ATT.05 may write: its own and the document removal of `add-employee-documents`. */
export const REMOVE_ACTIONS = [ATTACHMENT_REMOVE, 'employee.document_remove'] as const;

/** System files (design D8): no registered policy — read rules are constants here and a removal is 403. */
const SYSTEM_TYPES = new Set(['sales', 'refunds', 'import_jobs', 'exports']);

const notFound = () => new ProblemException(ErrorCode.NOT_FOUND, 404);
const forbidden = () => new ProblemException(ErrorCode.FORBIDDEN, 403);

@Injectable()
export class AttachmentRemoval {
  constructor(
    private readonly runner: TransactionRunner,
    private readonly repository: AttachmentsRepository,
    private readonly policies: AttachmentPolicies,
    private readonly fields: SingleImageFields,
    private readonly audit: Audit,
    private readonly names: UploaderNames,
    private readonly clock: Clock,
  ) {}

  async remove(
    caller: PolicyCaller,
    id: string,
    reason: string | null | undefined,
  ): Promise<AttachmentDto> {
    const row = await this.runner.run((tx) => this.run(tx, caller, id, reason));
    const names = await this.names.of([row.uploaded_by_user_id]);
    return toAttachment(row, names.get(row.uploaded_by_user_id) ?? '');
  }

  private async run(
    tx: Tx,
    caller: PolicyCaller,
    id: string,
    reason: string | null | undefined,
  ): Promise<AttachmentRow> {
    const row = isUuid(id) ? await this.repository.lockOne(tx, id) : null;
    if (row === null) throw notFound();
    const system = SYSTEM_TYPES.has(row.entity_type);
    const policy = system ? undefined : this.policies.of(row.entity_type, row.kind);
    if (!system && policy === undefined) throw notFound();

    // The policy's own refusal may answer before the 404 (a private code held at branch scope).
    const removeRight: PolicyDecision | undefined =
      policy === undefined ? undefined : await policy.remove(caller, row.entity_id);
    // 1. May the caller read it at all? Not even a deleted row is revealed to one who may not.
    const readable = system
      ? await this.systemReadable(tx, caller, row)
      : (await policy?.read(caller, row.entity_id)) === 'allow';
    if (!readable) throw notFound();
    if (row.deleted_at !== null) {
      this.audit.skip();
      return row;
    }
    // 2. A system file the caller may read is 403, never removable here.
    if (system) throw forbidden();
    // 3. The policy gives no remove right.
    if (removeRight === 'hidden') throw notFound();
    if (removeRight !== 'allow') throw forbidden();
    // 4. A reason, except for the caller's own staging file.
    const own = row.entity_type === STAGING_ENTITY && row.entity_id === caller.user_id;
    const given = (reason ?? '').trim();
    if (!own && given === '') throw new ProblemException(ErrorCode.REASON_REQUIRED, 400);
    // 5. The current file of a single-image field is replaced, never removed.
    for (const field of this.fields.ofEntityType(row.entity_type)) {
      if ((await field.current(tx, row.entity_id)) === row.id) {
        throw new ProblemException(ErrorCode.ATTACHMENT_IN_USE, 409, {
          context: { field: field.member },
        });
      }
    }
    // 6. The soft delete, and the audit rows with it.
    const now = this.clock.now();
    await this.repository.markDeleted(tx, row.id, caller.user_id, now);
    const why = given === '' ? null : given;
    await this.audit.emit({
      action: ATTACHMENT_REMOVE,
      entity_type: 'attachments',
      entity_id: row.id,
      after: { entity_type: row.entity_type, entity_id: row.entity_id, file_name: row.file_name },
      reason: why,
    });
    const entry = policy?.audit?.remove?.(caller, row, why);
    if (entry !== undefined && entry !== null) await this.audit.emit(entry);
    return { ...row, deleted_at: now, deleted_by_user_id: caller.user_id };
  }

  /** The Read column of the P8-RULE-03 policy table for a system file (design D8). */
  private async systemReadable(tx: Tx, caller: PolicyCaller, row: AttachmentRow): Promise<boolean> {
    const grants = RequestContext.current()?.grants;
    switch (row.entity_type) {
      case 'sales':
      case 'refunds': {
        const branchId = await this.repository.branchOfSystemFile(
          tx,
          row.entity_type,
          row.entity_id,
        );
        return branchId !== null && grants !== undefined && reaches(grants.readScope, branchId);
      }
      case 'exports':
        return (await this.repository.exportRequester(tx, row.entity_id)) === caller.user_id;
      default:
        // `import_jobs` — the code `import.run` of add-data-import.
        return grants?.has('import.run') ?? false;
    }
  }
}
