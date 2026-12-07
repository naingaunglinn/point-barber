import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { FIXTURE_IDS } from '@point/shared/testing';

// add-jobs-panel design D11: an `attachments` row as the owning changes will write it (the key
// `att/2026/10/<id>/original.<ext>` of ADR-014), inserted with Prisma. Test data only.

export interface AttachmentRowOptions {
  readonly id: string;
  readonly entityType: string;
  readonly entityId: string;
  readonly uploadedAt?: Date;
  readonly deletedAt?: Date | null;
  readonly deletedBy?: string | null;
  readonly uploadedBy?: string;
  readonly ext?: string;
}

/** The storage key `attachmentRow` gives a row of `id`. */
export const keyOf = (id: string, ext = 'png'): string => `att/2026/10/${id}/original.${ext}`;

export async function attachmentRow(
  prisma: PrismaService,
  options: AttachmentRowOptions,
): Promise<string> {
  const company = await prisma.companies.findFirstOrThrow({ select: { id: true } });
  const ext = options.ext ?? 'png';
  const uploader = options.uploadedBy ?? FIXTURE_IDS.users.E004;
  await prisma.attachments.create({
    data: {
      id: options.id,
      company_id: company.id,
      entity_type: options.entityType,
      entity_id: options.entityId,
      kind: 1,
      storage_key: keyOf(options.id, ext),
      file_name: `${options.entityType}.${ext}`,
      mime_type: ext === 'png' ? 'image/png' : 'text/csv',
      size_bytes: 100n,
      uploaded_by_user_id: uploader,
      uploaded_at: options.uploadedAt ?? new Date('2026-10-05T09:00:00+06:30'),
      deleted_at: options.deletedAt ?? null,
      deleted_by_user_id: options.deletedBy ?? null,
    },
  });
  return keyOf(options.id, ext);
}

/** An export file of Ko Aung (requester E004) uploaded at `uploadedAt`. */
export const exportFile = (prisma: PrismaService, id: string, uploadedAt: Date) =>
  attachmentRow(prisma, {
    id,
    entityType: 'exports',
    entityId: id,
    uploadedAt,
    ext: 'csv',
  });
