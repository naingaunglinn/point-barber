import { Injectable } from '@nestjs/common';
import { AttachmentKind, ErrorCode } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { isUuid } from '../../../common/http/uuid-v7.js';
import {
  type AttachmentDto,
  Attachments,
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
  ) {}

  /** The live documents of the employee, any status, newest first; no URL member (a link is P8.ATT.04). */
  async list(employeeId: string): Promise<{ items: AttachmentDto[] }> {
    const employee = isUuid(employeeId) ? await this.access.employee(employeeId) : null;
    if (employee === null) throw new ProblemException(ErrorCode.NOT_FOUND, 404);
    const rows = await this.attachments.liveOfKind(
      'employees',
      employee.id,
      AttachmentKind.DOCUMENT,
    );
    const names = await this.uploaders.of(rows.map((row) => row.uploaded_by_user_id));
    return {
      items: rows.map((row) => toAttachment(row, names.get(row.uploaded_by_user_id) ?? '')),
    };
  }
}
