import { Module, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import type { Logger } from 'pino';

import { TargetResolvers } from '../../common/access/resolvers.js';
import { Clock } from '../../common/clock/clock.js';
import { AppConfig } from '../../common/config/config.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { LOGGER } from '../../common/logging/logger.js';
import {
  AttachmentPolicies,
  PublicMediaRules,
  SingleImageFields,
} from './attachments/attachment-registries.js';
import { AttachmentReads } from './attachments/attachment-reads.js';
import { AttachmentRemoval } from './attachments/attachment-removal.js';
import { AttachmentUploads } from './attachments/attachment-uploads.js';
import { AttachmentsController } from './attachments/attachments.controller.js';
import { EXPORTS_PURGE, ExportsPurge } from './attachments/exports-purge.job.js';
import { UPLOADS_PURGE, UploadsPurge } from './attachments/uploads-purge.job.js';
import { Attachments } from './attachments/attachments.service.js';
import { ReceiptFilesLock } from './attachments/receipt-files-lock.js';
import { UploaderNames } from './attachments/uploader-names.js';
import {
  registerSingleImageFields,
  registerUploadPolicies,
} from './attachments/upload-policies.js';
import { AuditReads } from './audit/audit-reads.js';
import { Audit } from './audit/audit.service.js';
import { AuditedInterceptor } from './audit/audited.js';
import { BackupReports } from './backup/backup-reports.js';
import { BackupRuns } from './backup/backup-runs.js';
import { BackupRunsRepository } from './repositories/backup-runs.repository.js';
import { BackupsController } from './backup/backups.controller.js';
import { InternalBackupController } from './backup/internal-backups.controller.js';
import { RestoreCommands } from './backup/restore-commands.js';
import { RestoreLock } from './repositories/restore-lock.js';
import { CodeTables } from './code-tables/code-tables.js';
import { ChromiumDocumentRenderer } from './documents/chromium-renderer.js';
import { DocumentRenderer } from './documents/document-renderer.js';
import { ExportJobs } from './exports/export-jobs.js';
import { ExportPolicy } from './exports/export-policy.js';
import { EXPORT_RUN, ExportRunJob } from './exports/export-run.job.js';
import { ExportSources } from './exports/export-source.js';
import { ExportsController } from './exports/exports.controller.js';
import { ExportsService } from './exports/exports.service.js';
import { Idempotency } from './idempotency/idempotency.service.js';
import { IdempotentInterceptor } from './idempotency/idempotent.js';
import { BucketCheck } from './integrity/bucket-check.js';
import { INTEGRITY_CHECK_WEEKLY, IntegrityCheck } from './integrity/integrity-check.job.js';
import { ReferenceCheck } from './integrity/reference-check.js';
import { ReferenceCheckRepository } from './repositories/reference-check.repository.js';
import { JobsModule } from './jobs/jobs.module.js';
import { Jobs } from './jobs/jobs.service.js';
import { MailModule } from './mail/mail.module.js';
import { NotificationCatalogue } from './notifications/notification-catalogue.js';
import { NotificationInbox } from './notifications/notification-inbox.js';
import { NotificationTriggers } from './notifications/notification-triggers.js';
import { NotificationOnceLock } from './notifications/notification-once-lock.js';
import {
  NOTIFICATIONS_PURGE,
  NOTIFICATIONS_PURGE_CRON,
  NotificationsPurge,
} from './notifications/notifications-purge.job.js';
import { NotificationTypesSync } from './notifications/notification-types-sync.js';
import { Notifications } from './notifications/notifications.js';
import { NotificationsController } from './notifications/notifications.controller.js';
import { RecipientDirectory } from './notifications/recipient-directory.js';
import { RecipientRules } from './notifications/recipient-rules.js';
import { Observability } from './observability/observability.js';
import { PublicLimitGuard } from './rate-limit/public-limit.js';
import { RateLimiter } from './rate-limit/rate-limiter.js';
import { RealtimeBridge } from './realtime/bridge.js';
import { RealtimeGateway } from './realtime/gateway.js';
import { HandshakeGuard } from './realtime/handshake.js';
import { MaintenanceCut } from './realtime/maintenance-cut.js';
import { MidnightRoomRefresher } from './realtime/midnight-refresh.js';
import { RealtimeDirectory, SocketSessions } from './realtime/ports.js';
import { RealtimePublisher } from './realtime/publisher.js';
import { RoomPlanner } from './realtime/room-plan.js';
import { SocketIoPublisher } from './realtime/socket-io-publisher.js';
import { ReportCatalog } from './reports/report-catalog.js';
import { PrivateScope } from './reports/report-private-scope.js';
import { ReportRegistry } from './reports/report-registry.js';
import { ReportRunner } from './reports/report-runner.js';
import { ReportScope } from './reports/report-scope.js';
import { ApprovalCountsService } from './dashboards/approval-counts.service.js';
import { AttentionService } from './dashboards/attention.service.js';
import { DashboardRegistry } from './dashboards/dashboard-registry.js';
import { DashboardRunner } from './dashboards/dashboard-runner.js';
import {
  ApprovalCountsController,
  DashboardsController,
} from './dashboards/dashboards.controller.js';
import { MyDayService } from './dashboards/my-day.service.js';
import { OverviewService } from './dashboards/overview.service.js';
import { ReportsController } from './reports/reports.controller.js';
import { ReportsService } from './reports/reports.service.js';
import { StaffSessions } from './rate-limit/staff-sessions.js';
import { GlobalSearch } from './search/global-search.js';
import { SearchController } from './search/search.controller.js';
import { SearchPorts } from './search/search-ports.js';
import { AttachmentsRepository } from './repositories/attachments.repository.js';
import { ExportJobsRepository } from './repositories/export-jobs.repository.js';
import { ExportsRepository } from './repositories/exports.repository.js';
import { BranchClosuresRepository } from './repositories/branch-closures.repository.js';
import { IdempotencyRepository } from './repositories/idempotency.repository.js';
import { NotificationTypesRepository } from './repositories/notification-types.repository.js';
import { NotificationsRepository } from './repositories/notifications.repository.js';
import { OpeningHoursRepository } from './repositories/opening-hours.repository.js';
import { ReportBranchesRepository } from './repositories/report-branches.repository.js';
import { MaintenanceGate, StoreMaintenanceGate } from './settings/maintenance-gate.js';
import { CompanyOfSettings } from './settings/ports.js';
import { SettingsModule } from './settings/settings.module.js';
import { SettingsCommands } from './settings/settings-commands.js';
import { SettingsWriteController } from './settings/settings-write.controller.js';
import { SettingsWrites } from './settings/settings-writes.js';
import { TodayBranch, TodayBranchRegistry } from './settings/today-branch.js';
import { S3StorageService } from './storage/s3-storage.service.js';
import { StorageService } from './storage/storage.service.js';
import { BackupStatus } from './system/backup-status.js';
import { HealthController } from './system/health.controller.js';
import { SystemJobsController } from './system/jobs.controller.js';
import { MaintenanceController } from './system/maintenance.controller.js';
import { MaintenanceMode } from './system/maintenance-mode.js';
import { StatusController } from './system/status.controller.js';
import { SystemJobs } from './system/system-jobs.js';
import { SystemService } from './system/system.service.js';
import { AffectedBookings } from './website/affected-bookings.js';
import { BranchClosures } from './website/branch-closures.js';
import { BookingOptionsCache, BookingOptionsCacheHost } from './website/booking-options-cache.js';
import { ClosureAccess } from './website/closure-access.js';
import { ClosureBookings } from './website/closure-bookings.js';
import { ClosureEffects } from './website/closure-effects.js';
import { ClosureReads } from './website/closure-reads.js';
import { ClosureViews } from './website/closure-view.js';
import { ClosureWrites } from './website/closure-writes.js';
import { BookingQrReader } from './website/booking-qr.js';
import { ClosuresController } from './website/closures.controller.js';
import { OpeningHours } from './website/opening-hours.js';
import { PublicBarbersReader } from './website/public/public-barbers-reader.js';
import { PublicBranchReader } from './website/public/public-branch-reader.js';
import { PublicSiteController } from './website/public/public-site.controller.js';
import { PublicSiteReader } from './website/public/public-site-reader.js';
import { PublicSummaries } from './website/public/public-summaries.js';
import { OpeningHoursWrites } from './website/opening-hours-writes.js';
import { SharePreviewReader } from './website/share-preview.js';
import { SiteContent } from './website/site-content.js';
import { SiteContentReader } from './website/site-content-reader.js';
import { TeamOverviewReader } from './website/team-overview.js';
import { WebsiteController } from './website/website.controller.js';
import { WebsiteOverviewReader } from './website/website-overview.js';
import { WebsiteCatalog, WebsiteDirectory, WebsiteShifts } from './website/website-ports.js';
import { WebsiteRevalidate } from './website/website-revalidate.js';
import { WebsiteHoursController } from './website/website-hours.controller.js';
import { WebsitePeople } from './website/website-people.js';

// Bounded context `platform` (ADR-001 · docs/engineering/module-map.md): system health and status,
// the audit writer, idempotency, the rate limiter, background jobs, mail, error reporting, the settings
// store (add-settings-store) and the remaining seams, file storage, the document renderer, opening
// hours, the website refresh; notifications and uploads with later changes.
/**
 * The local MinIO's bucket, created when missing (development and test). MinIO may still be starting
 * when the API starts in the same stack, so a few tries one second apart; then a warning, never a stop.
 */
async function localBucket(storage: S3StorageService, bucket: string, log: Logger): Promise<void> {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      if ((await storage.ensureBucket()) === 'created') log.info({ bucket }, 'bucket created');
      return;
    } catch (error) {
      if (attempt === 5) {
        log.warn({ err: error, bucket }, 'bucket check failed — receipts cannot be stored');
        return;
      }
      await new Promise((done) => setTimeout(done, 1000));
    }
  }
}

@Module({
  imports: [JobsModule, MailModule, SettingsModule],
  controllers: [
    HealthController,
    StatusController,
    SystemJobsController,
    MaintenanceController,
    // add-backup-restore A2 / A3 — P8.BAK.01 – 04 and the internal P8.INT.01 – 03.
    BackupsController,
    InternalBackupController,
    SettingsWriteController,
    AttachmentsController,
    // add-data-export task 2.4 — P8.EXP.01 (the other three routes come with ExportJobs, part B).
    ExportsController,
    // add-notifications-inbox A2 — the bell's reads (P8.NTF.01 / 02).
    NotificationsController,
    // add-website-management — mounted part by part (website/not-built.ts): A2 the hours, A3 the
    // closures' list and create, A4 the edit and the archive.
    WebsiteHoursController,
    ClosuresController,
    // A5 — the overview, the team, the share preview, the booking QR and the refresh (the content save
    // answers 501 until A6).
    WebsiteController,
    // add-reports-sales — the report catalogue and the report routes P8.RPT.01 – .06 (part A: the shell).
    ReportsController,
    // add-dashboards A1 — P8.DSH.01 – 04, served from the registry the suppliers fill at module start.
    DashboardsController,
    ApprovalCountsController,
    // add-public-website-pages A1 / A2 — the public site API, P8.PUB.01 – 04 (P8.PUB.05 is #17's).
    PublicSiteController,
    // add-global-search A1 — P1.SYS.04, the search box's endpoint.
    SearchController,
  ],
  providers: [
    SystemService,
    // add-jobs-panel — P1.SYS.05: the job state and the backup summary behind GET /v1/system/jobs.
    BackupStatus,
    SystemJobs,
    BackupRunsRepository,
    BackupRuns,
    BackupReports,
    RestoreCommands,
    RestoreLock,
    // add-jobs-panel — the two jobs of this change: exports.purge (D5) and integrity.check_weekly (D7).
    ExportsPurge,
    UploadsPurge,
    ReferenceCheckRepository,
    ReferenceCheck,
    BucketCheck,
    IntegrityCheck,
    // add-settings-store — the store's write path beside the audit writer, P1.SET.03 / 04, P1.SYS.03.
    SettingsWrites,
    SettingsCommands,
    MaintenanceMode,
    AttachmentsRepository,
    Attachments,
    // add-attachments-upload — the upload, the reads and the three registries of design D8.
    AttachmentUploads,
    AttachmentReads,
    AttachmentRemoval,
    AttachmentPolicies,
    SingleImageFields,
    PublicMediaRules,
    UploaderNames,
    ReceiptFilesLock,
    // add-data-export design D1 / D2 — the registry of exportable lists and the export policy.
    ExportSources,
    ExportPolicy,
    ExportsRepository,
    ExportsService,
    // part B - the job of the queue `export.run` and the reads of *My exports* (design D4 / D6).
    ExportRunJob,
    ExportJobsRepository,
    ExportJobs,
    Audit,
    AuditReads,
    AuditedInterceptor,
    CodeTables,
    IdempotencyRepository,
    Idempotency,
    IdempotentInterceptor,
    OpeningHoursRepository,
    OpeningHours,
    SiteContent,
    // add-website-management task 1.6 — the closure loader of P8.WEB.07 / 08 (design D2).
    BranchClosuresRepository,
    ClosureAccess,
    // A2 — the week of opening hours and the people reads registered by people (design D1 / D5).
    WebsitePeople,
    OpeningHoursWrites,
    // A3 — closures: the dates a closure covers, the list, the create and the bookings inside (D1 / D6 / D7).
    BranchClosures,
    ClosureBookings,
    AffectedBookings,
    // add-global-search A1 — the ports `booking` and `sales` register their groups with (design D1).
    SearchPorts,
    GlobalSearch,
    ClosureViews,
    ClosureReads,
    ClosureEffects,
    ClosureWrites,
    // A5 — the readers of the overview, team, share preview and QR, and the ports the other modules fill.
    WebsiteDirectory,
    WebsiteCatalog,
    WebsiteShifts,
    SiteContentReader,
    WebsiteOverviewReader,
    TeamOverviewReader,
    SharePreviewReader,
    BookingQrReader,
    WebsiteRevalidate,
    // add-notifications-inbox A1 — the emit port, the catalogue and its sync, the bell's reads (design D1).
    NotificationCatalogue,
    NotificationTypesRepository,
    NotificationsRepository,
    NotificationTypesSync,
    NotificationOnceLock,
    NotificationsPurge,
    RecipientDirectory,
    RecipientRules,
    Notifications,
    NotificationInbox,
    NotificationTriggers,
    // add-reports-sales — the report shell (design D1): reports register themselves at module start.
    ReportBranchesRepository,
    ReportRegistry,
    ReportScope,
    PrivateScope,
    ReportRunner,
    ReportCatalog,
    ReportsService,
    // add-dashboards A1 — the registry and the four read services (design D1); suppliers register entries.
    DashboardRegistry,
    DashboardRunner,
    OverviewService,
    AttentionService,
    MyDayService,
    ApprovalCountsService,
    PublicSummaries,
    PublicBranchReader,
    PublicBarbersReader,
    PublicSiteReader,
    PublicLimitGuard,
    StaffSessions,
    RateLimiter,
    Observability,
    // add-realtime-gateway — the bridge from a committed event to the publisher (A2), the socket gateway, its
    // handshake and rooms, the 00:00 recompute and the maintenance cut (A3 – A5). The two ports are filled by
    // `auth` and `people` at start-up (design D1); the publisher is the socket one — the integration tests
    // replace it with `InMemoryRealtimePublisher`.
    RealtimeBridge,
    SocketSessions,
    RealtimeDirectory,
    HandshakeGuard,
    RoomPlanner,
    SocketIoPublisher,
    { provide: RealtimePublisher, useExisting: SocketIoPublisher },
    RealtimeGateway,
    MidnightRoomRefresher,
    MaintenanceCut,
    // ADR-013: one headless Chromium per API process, launched on first use (design D10).
    { provide: DocumentRenderer, useClass: ChromiumDocumentRenderer },
    // The seams of design D13: the maintenance gate on the store (add-settings-store design D9);
    // scheduling and attendance replace TodayBranch.
    { provide: MaintenanceGate, useClass: StoreMaintenanceGate },
    TodayBranchRegistry,
    { provide: TodayBranch, useExisting: TodayBranchRegistry },
    // A4 — the booking-options cache port of a closure write (design D9); add-public-booking-modal fills it.
    BookingOptionsCacheHost,
    { provide: BookingOptionsCache, useExisting: BookingOptionsCacheHost },
    // ADR-014: the bucket of generated documents (add-walkin-visit-checkout design D10). In development
    // and test the local MinIO's bucket is created when missing; a failure is a warning, never a stop.
    {
      provide: StorageService,
      useFactory: async (config: AppConfig, log: Logger) => {
        const storage = new S3StorageService(config);
        if (config.env.APP_ENV === 'development' || config.env.APP_ENV === 'test') {
          await localBucket(storage, config.env.S3_BUCKET_APP, log);
        }
        return storage;
      },
      inject: [AppConfig, LOGGER],
    },
  ],
  exports: [
    ExportSources,
    ExportPolicy,
    // add-salaries-pay-tab task 1.8 — payroll writes `payroll.manual_allocation` through it (D5).
    SettingsWrites,
    BackupRuns,
    ReportRegistry,
    DashboardRegistry,
    Attachments,
    AttachmentPolicies,
    SingleImageFields,
    PublicMediaRules,
    UploaderNames,
    ReceiptFilesLock,
    Audit,
    AuditReads,
    AuditedInterceptor,
    CodeTables,
    DocumentRenderer,
    Idempotency,
    IdempotentInterceptor,
    Notifications,
    NotificationCatalogue,
    RecipientDirectory,
    OpeningHours,
    SiteContent,
    WebsitePeople,
    BranchClosures,
    ClosureBookings,
    SearchPorts,
    BookingOptionsCache,
    BookingOptionsCacheHost,
    WebsiteDirectory,
    WebsiteCatalog,
    WebsiteShifts,
    SiteContentReader,
    RateLimiter,
    StaffSessions,
    SocketSessions,
    RealtimeDirectory,
    SettingsModule,
    MaintenanceGate,
    TodayBranch,
    TodayBranchRegistry,
    StorageService,
    JobsModule,
    MailModule,
  ],
})
export class PlatformModule implements OnModuleInit, OnApplicationBootstrap {
  constructor(
    private readonly closureAccess: ClosureAccess,
    private readonly targets: TargetResolvers,
    private readonly policies: AttachmentPolicies,
    private readonly fields: SingleImageFields,
    private readonly publicRules: PublicMediaRules,
    private readonly company: CompanyOfSettings,
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly typesSync: NotificationTypesSync,
    private readonly jobs: Jobs,
    private readonly clock: Clock,
    private readonly exportsPurge: ExportsPurge,
    private readonly notificationsPurge: NotificationsPurge,
    private readonly uploadsPurge: UploadsPurge,
    private readonly integrityCheck: IntegrityCheck,
    private readonly exportSources: ExportSources,
    private readonly exportRun: ExportRunJob,
    private readonly attachmentRows: AttachmentsRepository,
    private readonly triggers: NotificationTriggers,
  ) {}

  onModuleInit(): void {
    this.jobs.register(EXPORTS_PURGE, () => this.exportsPurge.run(this.clock.now()));
    this.jobs.schedule(EXPORTS_PURGE, '0 * * * *');
    // add-notifications-inbox design D7: the nightly purge of notifications older than 90 days.
    this.jobs.register(NOTIFICATIONS_PURGE, () => this.notificationsPurge.run(this.clock.now()));
    this.jobs.schedule(NOTIFICATIONS_PURGE, NOTIFICATIONS_PURGE_CRON);
    // add-attachments-upload design D11: the staging rule and the objects of deleted files, hourly on the hour.
    this.jobs.register(UPLOADS_PURGE, () => this.uploadsPurge.run(this.clock.now()));
    this.jobs.schedule(UPLOADS_PURGE, '0 * * * *');
    // One export at a time in a process: a 50,000-row file is built in memory (design D3 / D4).
    this.jobs.register(
      EXPORT_RUN,
      (data: { export_id: string }, attempt) => this.exportRun.handle(data, attempt),
      {
        localConcurrency: 1,
      },
    );
    this.jobs.register(INTEGRITY_CHECK_WEEKLY, () => this.integrityCheck.run());
    this.jobs.schedule(INTEGRITY_CHECK_WEEKLY, '0 5 * * 1');
    this.closureAccess.register(this.targets);
    registerUploadPolicies(this.policies, () => this.company.id());
    registerSingleImageFields(this.fields, (tx, type, id) =>
      this.attachmentRows.currentImage(tx, type, id),
    );
    // `job.failed` and `login.new_device` (add-notifications-inbox design D9 · D10).
    this.triggers.register();
    // The catalogue file into notification_types (add-notifications-inbox design D3).
    this.codeTables.contribute('notification types', 40, () =>
      this.runner.run((tx) => this.typesSync.run(tx)),
    );
  }

  /** After every module's `onModuleInit` the registries of the attachments module accept no more (design D8). */
  onApplicationBootstrap(): void {
    this.policies.freeze();
    this.fields.freeze();
    this.publicRules.freeze();
    // add-data-export design D1 — the list adapters register in onModuleInit, then the registry closes.
    this.exportSources.freeze();
  }
}
