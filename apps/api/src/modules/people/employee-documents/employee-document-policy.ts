import { AttachmentKind, EMPLOYEE_DOCUMENT_ACTION, ErrorCode } from '@point/shared';

import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import type { AttachmentPolicy } from '../../platform/index.js';

// The `("employees", 1)` policy of P8-RULE-03 — an employee's documents (add-employee-documents design D3 ·
// D-EMP-03 · owner F11 · API-PERM-03 / 07): read and remove only for a caller who holds `employee.documents`
// through a company-scope assignment. Registered by `people` in its `onModuleInit`; `platform` knows nothing
// of it (CG-ARCH-02). The grants are the ones the access guard built for the request (P1-RULE-05), the same
// rule that `@Can('employee.documents', { level: 'private' })` applies to the list.

export const EMPLOYEE_DOCUMENTS_CODE = 'employee.documents';

/** What the caller holds of `employee.documents`: company scope, a branch scope (which reaches nothing), or none. */
export type DocumentReach = 'company' | 'branch' | 'none';

export function documentReach(): DocumentReach {
  const grants = RequestContext.current()?.grants;
  if (grants === undefined || !grants.has(EMPLOYEE_DOCUMENTS_CODE)) return 'none';
  return grants.isCompany(EMPLOYEE_DOCUMENTS_CODE) ? 'company' : 'branch';
}

export const employeeDocumentPolicy = (): AttachmentPolicy => ({
  entity_type: 'employees',
  kind: AttachmentKind.DOCUMENT,
  // A row the caller may not read answers 404 with the body of an unknown id, and a list leaves it out
  // (owner OC1 = C, OC2 = A): `hidden`, never `deny`.
  read: () => (documentReach() === 'company' ? 'allow' : 'hidden'),
  remove: () => {
    const reach = documentReach();
    if (reach === 'company') return 'allow';
    // P8-RULE-05: a branch-scope grant reaches nothing — 403 `company_scope_required` (owner OC1 = C); a
    // caller with no grant at all learns nothing about the row (404).
    if (reach === 'branch') throw new ProblemException(ErrorCode.COMPANY_SCOPE_REQUIRED, 403);
    return 'hidden';
  },
  audit: {
    // P8-RULE-20: one `employee.document_view` row per link issued; `branch_id` stays NULL (owner OC4 = A).
    url: (_caller, row, request) => ({
      action: EMPLOYEE_DOCUMENT_ACTION.VIEW,
      entity_type: 'employees',
      entity_id: row.entity_id,
      after: {
        attachment_id: row.id,
        file_name: row.file_name,
        variant: request.variant,
        download: request.download,
      },
    }),
    // P8-RULE-20 · owner OC3 = B: a removal also writes this row, beside the default `attachment.remove` row
    // (P8.ATT.05 declares both actions). `branch_id` stays NULL; the reason is the one the caller gave.
    remove: (_caller, row, reason) => ({
      action: EMPLOYEE_DOCUMENT_ACTION.REMOVE,
      entity_type: 'employees',
      entity_id: row.entity_id,
      after: { attachment_id: row.id, file_name: row.file_name },
      reason,
    }),
  },
});
