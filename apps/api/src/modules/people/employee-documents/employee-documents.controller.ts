import { Controller, Get, Param } from '@nestjs/common';

import { Can } from '../../../common/access/declarations.js';
import type { AttachmentDto } from '../../platform/index.js';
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
}
