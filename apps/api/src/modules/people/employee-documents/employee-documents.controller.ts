import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { EMPLOYEE_DOCUMENT_ACTION, documentAttachSchema } from '@point/shared';

import { Can } from '../../../common/access/declarations.js';
import { ZBody } from '../../../common/http/zod-validation.pipe.js';
import { type AttachmentDto, Audited } from '../../platform/index.js';
import { EmployeeDocuments } from './employee-documents.js';

// P8.DOC.01 (add-employee-documents design D4 · API-PERM-02): one access declaration, one service call. The
// level is `private` — company scope only: a branch-scope holder is 403 `company_scope_required`, a caller
// without the code 403 `forbidden`, and the guard answers before the employee is looked up.
@Controller('v1/employees')
export class EmployeeDocumentsController {
  constructor(private readonly documents: EmployeeDocuments) {}

  /** P8.DOC.01 — the live kind-1 files of the employee, newest first; any employee status. */
  @Get(':id/documents')
  @Can('employee.documents', { level: 'private' })
  list(@Param('id') id: string): Promise<{ items: AttachmentDto[] }> {
    return this.documents.list(id);
  }

  /**
   * P8.DOC.02 — links 1 – 20 of the caller's own staging files to the employee and answers the whole live list.
   * `@Audited` names the add action and no `target`, so the row's `branch_id` stays NULL (P8-RULE-20).
   */
  @Post(':id/documents')
  @HttpCode(200)
  @Can('employee.documents', { level: 'private' })
  @Audited({ actions: [EMPLOYEE_DOCUMENT_ACTION.ADD] })
  attach(
    @Param('id') id: string,
    @ZBody(documentAttachSchema) body: { attachment_ids: string[] },
  ): Promise<{ items: AttachmentDto[] }> {
    return this.documents.attach(id, body.attachment_ids);
  }
}
