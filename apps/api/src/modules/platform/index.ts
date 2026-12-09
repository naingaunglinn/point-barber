// Public surface of the `platform` module (CG-ARCH-01 · ADR-001 rule 1): other modules import
// only from here.
export {
  type AttachmentRow,
  Attachments,
  type GeneratedFile,
  type LinkTarget,
} from './attachments/attachments.service.js';
export { type AttachmentDto, toAttachment } from './attachments/attachment-dto.js';
export {
  type AttachmentPolicy,
  type AttachmentPolicyAudit,
  type AuditEntry,
  type UrlRequest,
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
export { BackupRuns } from './backup/backup-runs.js';
export { AuditReads } from './audit/audit-reads.js';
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
export { type JobAttempt, type JobHandler, type JobStatus, Jobs } from './jobs/jobs.service.js';
export { Mail } from './mail/mail.service.js';
export { publicImagePath } from './website/public/public-image-path.js';
export { PlatformModule } from './platform.module.js';
export {
  IN_MEMORY_PUBLISHER_KEEPS,
  InMemoryRealtimePublisher,
  type SessionMessage,
} from './realtime/in-memory-publisher.js';
export {
  type ConnectedUser,
  type RealtimeMessage,
  RealtimePublisher,
  type RefreshResult,
} from './realtime/publisher.js';
export { RealtimeDirectory, type SocketSessionState, SocketSessions } from './realtime/ports.js';
export {
  BOOKING_CREATE_IP_BUCKET,
  BOOKING_CREATE_PHONE_BUCKET,
  BOOKING_CREATE_PHONE_LIMIT,
  BOOKING_CREATE_WINDOW_SECONDS,
  PUBLIC_AVAILABILITY_BUCKET,
  PUBLIC_READ_BUCKET,
  PublicLimit,
  PublicLimitGuard,
} from './rate-limit/public-limit.js';
export { StaffSessions } from './rate-limit/staff-sessions.js';
export {
  type BookingReach,
  type BookingSearchPort,
  type CustomerSearchPort,
  type EmployeeSearchPort,
  type SaleSearchPort,
  SearchPorts,
} from './search/search-ports.js';
export { RateLimiter, type RateLimitResult } from './rate-limit/rate-limiter.js';
export { type ExportLanguage, type ExportSource, ExportSources } from './exports/export-source.js';
export { Comparison, type PreviousPeriod } from './reports/comparison.js';
export {
  type PreparedReport,
  type ReportBody,
  type ReportContext,
  type ReportDefinition,
  type ReportFlag,
  type ReportNote,
  type ReportScopeValue,
} from './reports/report-definition.js';
export { PrivateScope } from './reports/report-private-scope.js';
export {
  ReportExports,
  type ReportExportDetail,
  type ReportExportInput,
} from './reports/report-export.js';
export { ReportRegistry } from './reports/report-registry.js';
export { ReportRunner } from './reports/report-runner.js';
export { ReportScope } from './reports/report-scope.js';
export {
  ReportTables,
  type PageQuery,
  type SortColumn,
  type SortType,
  type TableSpec,
} from './repositories/report-tables.repository.js';
export {
  type DashboardApprovalEntry,
  type DashboardCardEntry,
  type DashboardCardLink,
  type DashboardContext,
  type DashboardRange,
  DashboardRegistry,
  type DashboardSectionEntry,
  type DashboardTileEntry,
  type MyDaySection,
  type TilePeriod,
  type TileValue,
} from './dashboards/dashboard-registry.js';
export { ComparisonPeriods } from './dashboards/comparison-periods.js';
export { MaintenanceGate } from './settings/maintenance-gate.js';
export {
  CompanyOfSettings,
  EarningsFlagUsers,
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
export {
  type SettingWriteRequest,
  type SettingWriteResult,
  SettingsWrites,
} from './settings/settings-writes.js';
export { type RefCheck, SettingRefs } from './settings/setting-refs.js';
export { TodayBranch, TodayBranchRegistry } from './settings/today-branch.js';
export { InMemoryStorageService } from './storage/in-memory-storage.service.js';
export {
  StorageObjectMissing,
  StorageService,
  type StoredObjectInfo,
} from './storage/storage.service.js';
export { type BackupKind, type BackupSummary } from './system/backup-status.js';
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
export { BookingOptionsCache, BookingOptionsCacheHost } from './website/booking-options-cache.js';
export { type OpeningDay, OpeningHours } from './website/opening-hours.js';
export { WebsitePeople } from './website/website-people.js';
export {
  type ShiftBranch,
  type PublicBranchServiceGroup,
  type WebsiteBranch,
  type WebsiteBranchName,
  type WebsiteCatalogReads,
  type WebsiteCompany,
  type WebsiteCompanyContact,
  type WebsiteDirectoryReads,
  type WebsiteProfile,
  type WebsitePublicBranch,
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
