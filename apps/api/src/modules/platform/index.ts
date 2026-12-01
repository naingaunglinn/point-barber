// Public surface of the `platform` module (CG-ARCH-01 · ADR-001 rule 1): other modules import
// only from here.
export {
  type AttachmentRow,
  Attachments,
  type GeneratedFile,
} from './attachments/attachments.service.js';
export {
  type AttachmentPolicy,
  AttachmentPolicies,
  type PolicyCaller,
  type PolicyDecision,
  type PublicMediaRule,
  PublicMediaRules,
  type SingleImageField,
  SingleImageFields,
} from './attachments/attachment-registries.js';
export { UploaderNames } from './attachments/uploader-names.js';
export { type AttachmentVariant, type VariantSource } from './attachments/variant-object.js';
export { ReceiptFilesLock } from './attachments/receipt-files-lock.js';
export { Audit, type AuditEvent } from './audit/audit.service.js';
export { Audited, type AuditedOptions } from './audit/audited.js';
export { CodeTables, SYNC_CODE_TABLES } from './code-tables/code-tables.js';
export {
  type EmitInput,
  type EmitResult,
  type JsonValue,
  Notifications,
} from './notifications/notifications.js';
export { NotificationCatalogue } from './notifications/notification-catalogue.js';
export {
  InvalidEmit,
  NotificationsInTransaction,
  UnknownNotificationType,
} from './notifications/notification-errors.js';
export { RecipientDirectory, type RecipientReads } from './notifications/recipient-directory.js';
export { DocumentRenderer, type PdfPage } from './documents/document-renderer.js';
export { InMemoryDocumentRenderer } from './documents/in-memory-renderer.js';
export { type PaperWidthMm, PRINTER_WIDTH_PX } from './documents/paper.js';
export type { RenderPriority } from './documents/render-queue.js';
export { Idempotency, type IdempotentSpec } from './idempotency/idempotency.service.js';
export { Idempotent, IdempotencyKey } from './idempotency/idempotent.js';
export { type JobAttempt, type JobHandler, Jobs } from './jobs/jobs.service.js';
export { Mail } from './mail/mail.service.js';
export { PlatformModule } from './platform.module.js';
export { RateLimiter, type RateLimitResult } from './rate-limit/rate-limiter.js';
export { MaintenanceGate } from './settings/maintenance-gate.js';
export {
  CompanyOfSettings,
  RegisteredGrantSource,
  SettingBranches,
  UserNames,
} from './settings/ports.js';
export {
  CLIENT_READABLE_KEYS,
  type SettingKey,
  SettingsReader,
  type SettingValues,
} from './settings/settings-reader.js';
export { TodayBranch } from './settings/today-branch.js';
export { InMemoryStorageService } from './storage/in-memory-storage.service.js';
export {
  StorageObjectMissing,
  StorageService,
  type StoredObjectInfo,
} from './storage/storage.service.js';
export {
  BranchClosures,
  type ClosedDate,
  type ClosedDatesQuery,
} from './website/branch-closures.js';
export {
  type BookedInRange,
  type BookedRange,
  ClosureBookings,
  type ClosureBookingReads,
} from './website/closure-bookings.js';
export { type OpeningDay, OpeningHours } from './website/opening-hours.js';
export { WebsitePeople } from './website/website-people.js';
export {
  type ShiftBranch,
  type WebsiteBranch,
  type WebsiteBranchName,
  type WebsiteCatalogReads,
  type WebsiteCompany,
  type WebsiteDirectoryReads,
  type WebsiteProfile,
  type WebsiteShiftReads,
  WebsiteCatalog,
  WebsiteDirectory,
  WebsiteShifts,
} from './website/website-ports.js';
export {
  SITE_CONTENT_CHANGED,
  SITE_REVALIDATE,
  SiteContent,
  type SiteTag,
} from './website/site-content.js';
