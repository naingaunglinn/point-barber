import { Injectable } from '@nestjs/common';
import {
  AttachmentKind,
  EMPLOYEE_DOCUMENT_ACTION,
  EMPLOYEE_DOCUMENT_MAX,
  ErrorCode,
} from '@point/shared';

import { TransactionRunner } from '../../../common/database/transaction-runner.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import {
  type AttachmentDto,
  Attachments,
  Audit,
  UploaderNames,
  toAttachment,
} from '../../platform/index.js';
import { AccessRepository } from '../repositories/access.repository.js';

// An employee's documents (add-employee-documents design D4 · P8.DOC.01). The rows are `attachments` rows of
// `("employees", 1)`; this module reads them only through `Attachments` (CG-ARCH-02). The access rule is the
// controller's `@Can(…, { level: 'private' })`, decided before the employee is looked up, so a caller without
// the code learns nothing about which employee ids exist.

@Injectable()
export class EmployeeDocuments {
  constructor(
    private readonly attachments: Attachments,
    private readonly uploaders: UploaderNames,
    private readonly access: AccessRepository,
    private readonly runner: TransactionRunner,
    private readonly audit: Audit,
  ) {}

  /** The live documents of the employee, any status, newest first; no URL member (a link is P8.ATT.04). */
  async list(employeeId: string): Promise<{ items: AttachmentDto[] }> {
    const employee = await this.employee(employeeId);
    return this.listOf(employee.id);
  }

  /**
   * P8.DOC.02 — links the caller's own fresh staging files of purpose `document` to the employee in one
   * transaction (design D4): de-duplicate, `Attachments.link` with `kinds: [1]` and `max: 20` (it takes the
   * entity's advisory lock first, so two requests at 19 never make 21), one `employee.document_add` row for
   * each file it re-pointed — none for a repeat — then the whole live list. A refusal of `link` is 422
   * `attachment_invalid` and links nothing; the audit row and the link share the transaction, so a failed
   * insert rolls the link back (P8-RULE-20 · `branch_id` stays NULL).
   */
  async attach(
    employeeId: string,
    attachmentIds: readonly string[],
  ): Promise<{ items: AttachmentDto[] }> {
    const employee = await this.employee(employeeId);
    const ids = [...new Set(attachmentIds)];
    return this.runner.run(async (tx) => {
      const linked = await this.attachments.link(tx, ids, {
        entity_type: 'employees',
        entity_id: employee.id,
        kinds: [AttachmentKind.DOCUMENT],
        max: EMPLOYEE_DOCUMENT_MAX,
      });
      if (linked.length === 0) this.audit.skip();
      for (const id of linked) {
        const row = await this.attachments.findLive(id);
        await this.audit.emit({
          action: EMPLOYEE_DOCUMENT_ACTION.ADD,
          entity_type: 'employees',
          entity_id: employee.id,
          after: { attachment_id: id, file_name: row?.file_name ?? '' },
        });
      }
      return this.listOf(employee.id);
    });
  }

  private async employee(employeeId: string): Promise<{ id: string; user_id: string }> {
    const employee = isUuid(employeeId) ? await this.access.employee(employeeId) : null;
    if (employee === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    return employee;
  }

  private async listOf(employeeId: string): Promise<{ items: AttachmentDto[] }> {
    const rows = await this.attachments.liveOfKind(
      'employees',
      employeeId,
      AttachmentKind.DOCUMENT,
    );
    const names = await this.uploaders.of(rows.map((row) => row.uploaded_by_user_id));
    return {
      items: rows.map((row) => toAttachment(row, names.get(row.uploaded_by_user_id) ?? '')),
    };
  }
}
