import { ErrorCode, ScopeType } from '@point/shared';
import { describe, expect, it } from 'vitest';

import { type AssignmentRow, GrantSet } from '../../../common/access/grant-set.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { AttachmentPolicies, type AttachmentRow } from '../../platform/index.js';
import { employeeDocumentPolicy } from './employee-document-policy.js';

// add-employee-documents task 3.1 (the rule itself, without a request) — "Employee documents … are read and
// removed only by a company-scope holder of employee.documents" (P8-RULE-03 table · P8-RULE-05 · owner OC1 = C):
// read is `allow` for a company-scope holder and `hidden` for everyone else; remove is `allow`, `hidden` for a
// caller without the code, and 403 `company_scope_required` for a caller who holds it at branch scope only.
const B3 = 'b3';
const ZIN = { user_id: 'zin' };
const row = (scope: number): AssignmentRow => ({
  code: 'employee.documents',
  module: 'employee',
  scope_type: scope,
  revoked_at: null,
  permission_archived_at: null,
  role_archived_at: null,
  role_status: 1,
  branch_ids: scope === ScopeType.COMPANY ? [] : [B3],
});
const withGrants = <T>(assignments: AssignmentRow[], fn: () => T): T =>
  RequestContext.run(
    {
      request_id: 'r1',
      grants: GrantSet.build(
        {
          assignments,
          branches: [{ branch_id: B3, effective_from: '2026-09-01', effective_to: null }],
        },
        '2026-10-05',
      ),
    },
    fn,
  );
const policy = employeeDocumentPolicy();

describe('the ("employees", 1) policy', () => {
  it('is the pair of the employee documents, with a view audit and a remove audit', () => {
    expect([policy.entity_type, policy.kind]).toStrictEqual(['employees', 1]);
    expect(Object.keys(policy.audit ?? {})).toStrictEqual(['url', 'remove']);
  });

  it('audit.remove is employee.document_remove of the employee, with the file and the reason (task 5.2)', () => {
    const file = { id: 'a1', entity_id: 'e4', file_name: 'nrc-front.pdf' } as AttachmentRow;
    expect(policy.audit?.remove?.(ZIN, file, 'Wrong scan')).toStrictEqual({
      action: 'employee.document_remove',
      entity_type: 'employees',
      entity_id: 'e4',
      after: { attachment_id: 'a1', file_name: 'nrc-front.pdf' },
      reason: 'Wrong scan',
    });
  });

  it('a company-scope holder reads and removes', async () => {
    await withGrants([row(ScopeType.COMPANY)], async () => {
      expect(await policy.read(ZIN, 'e4')).toBe('allow');
      expect(await policy.remove(ZIN, 'e4')).toBe('allow');
    });
  });

  it('a branch-scope holder reads nothing (hidden) and a removal is 403 company_scope_required', async () => {
    await withGrants([row(ScopeType.BRANCHES)], async () => {
      expect(await policy.read(ZIN, 'e4')).toBe('hidden');
      expect(() => policy.remove(ZIN, 'e4')).toThrow(ProblemException);
      expect(() => policy.remove(ZIN, 'e4')).toThrow(
        expect.objectContaining({ code: ErrorCode.COMPANY_SCOPE_REQUIRED, status: 403 }),
      );
    });
  });

  it('a caller without the code, or outside a request, is hidden on read and on remove', async () => {
    await withGrants([], async () => {
      expect(await policy.read(ZIN, 'e4')).toBe('hidden');
      expect(await policy.remove(ZIN, 'e4')).toBe('hidden');
    });
    expect(await policy.read(ZIN, 'e4')).toBe('hidden');
    expect(await policy.remove(ZIN, 'e4')).toBe('hidden');
  });

  it('the view audit names the employee, the file and what the link was asked for', () => {
    const attachment = {
      id: 'a1',
      entity_id: 'e4',
      file_name: 'nrc-front.pdf',
    } as AttachmentRow;
    expect(policy.audit?.url?.(ZIN, attachment, { variant: 'w400', download: true })).toStrictEqual(
      {
        action: 'employee.document_view',
        entity_type: 'employees',
        entity_id: 'e4',
        after: { attachment_id: 'a1', file_name: 'nrc-front.pdf', variant: 'w400', download: true },
      },
    );
  });

  it('registering the pair twice stops start-up, naming it', () => {
    const policies = new AttachmentPolicies();
    policies.register(employeeDocumentPolicy());
    expect(() => policies.register(employeeDocumentPolicy())).toThrow(
      'AttachmentPolicies: ("employees", 1) is registered twice',
    );
  });
});
