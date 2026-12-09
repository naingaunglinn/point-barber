import { type AttachmentView, attachmentSchema } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

// add-employee-documents — an `Attachment` of an employee's documents (spec-fixtures §12.2): `nrc-front.pdf`,
// 153,600 bytes, uploaded by U Kyaw Zin on 05/Oct/2026 at 10:05 AM for Ko Aung. Parsed by the strict schema,
// so a fixture never carries a member the API does not.
const AUNG = FIXTURE_IDS.employees.E004;
const ZIN_USER = FIXTURE_IDS.users.E001;

export const DOCUMENT_IDS = {
  NRC: '0199a3f2-0000-7000-8a00-000000000101',
  CONTRACT: '0199a3f2-0000-7000-8a00-000000000102',
  RECEIPT: '0199a3f2-0000-7000-8a00-000000000103',
} as const;

export function documentOf(overrides: Partial<AttachmentView> = {}): AttachmentView {
  return attachmentSchema.parse({
    id: DOCUMENT_IDS.NRC,
    entity_type: 'employees',
    entity_id: AUNG,
    kind: 1,
    file_name: 'nrc-front.pdf',
    mime_type: 'application/pdf',
    size_bytes: 153_600,
    image: null,
    staging: false,
    expires_at: null,
    uploaded_by: { user_id: ZIN_USER, display_name: 'U Kyaw Zin' },
    uploaded_at: '2026-10-05T10:05:00+06:30',
    deleted_at: null,
    ...overrides,
  });
}
