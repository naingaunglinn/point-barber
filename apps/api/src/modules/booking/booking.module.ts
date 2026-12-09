import { Module, type OnModuleInit } from '@nestjs/common';

import { OrSelfResolvers, TargetResolvers } from '../../common/access/resolvers.js';
import { TransactionRunner } from '../../common/database/transaction-runner.js';
import { CatalogModule, CatalogueBookings } from '../catalog/index.js';
import { BranchUsage, PeopleModule, StatusWarnings } from '../people/index.js';
import {
  BookingOptionsCacheHost,
  ClosureBookings,
  CodeTables,
  PlatformModule,
  ExportSources,
  ReportRegistry,
  SearchPorts,
} from '../platform/index.js';
import { BookingsOutsideShift, SchedulingModule } from '../scheduling/index.js';
import { CancelReasonReads } from './cancel-reasons/cancel-reason-reads.js';
import { CancelReasonSeed } from './cancel-reasons/cancel-reason-seed.js';
import { CancelReasonWrites } from './cancel-reasons/cancel-reason-writes.js';
import { BookingCreate } from './bookings/booking-create.js';
import { BookingListController } from './bookings/booking-list.controller.js';
import { BookingListView } from './bookings/booking-list-view.js';
import { BookingList } from './bookings/booking-list.js';
import { BookingChangesController } from './changes/booking-changes.controller.js';
import { BookingCancel } from './changes/booking-cancel.js';
import { BookingReschedule } from './changes/booking-reschedule.js';
import { SlotRelease } from './changes/slot-release.js';
import { ReschedulePlanner } from './changes/reschedule-planner.js';
import { ReschedulePreview } from './changes/reschedule-preview.js';
import { RescheduleReads } from './changes/reschedule-reads.js';
import { BookingDetails } from './bookings/booking-details.js';
import { MyBookings } from './bookings/my-bookings.js';
import { BookingItems } from './bookings/booking-items.js';
import { BookingPricing } from './bookings/booking-pricing.js';
import { BookingReplayInterceptor } from './bookings/booking-replay.interceptor.js';
import { BookingTokenLock } from './bookings/booking-token-lock.js';
import { BookingView } from './bookings/booking-view.js';
import { BookingsForCatalogue } from './bookings/bookings-for-catalogue.js';
import { BookedBlocks } from './bookings/booked-blocks.js';
import { BookingAccess } from './bookings/booking-access.js';
import { BookingsController, MyBookingsController } from './bookings/bookings.controller.js';
import { CalendarFeed } from './calendar/calendar-feed.js';
import { CalendarFeedController } from './calendar/calendar.controller.js';
import { ManageToken } from './bookings/manage-token.js';
import { BookingItemsForVisit } from './bookings/booking-items-for-visit.js';
import { BookingLifecycle } from './bookings/booking-lifecycle.js';
import { BookingVisitLookup } from './bookings/booking-visit-lookup.js';
import { Bookings } from './bookings/bookings.js';
import { CancelReasonsController } from './cancel-reasons/cancel-reasons.controller.js';
import { CancelReasons } from './cancel-reasons/cancel-reasons.js';
import { CustomerStats } from './customers/customer-stats.js';
import { CustomerTimeline } from './customers/customer-timeline.js';
import { CustomersController } from './customers/customers.controller.js';
import { Customers } from './customers/customers.js';
import { BookingNotifier } from './notifications/booking-notifier.js';
import { BookingReads } from './reads/booking-reads.js';
import { FutureBookingWarnings } from './reads/future-booking-warnings.js';
import { BookingsCustomersExport } from './reports/bookings-customers.export.js';
import { BookingsCustomersReport } from './reports/bookings-customers.report.js';
import { VisitCustomersRegistry } from './reports/visit-customers-port.js';
import { BookingListRepository } from './repositories/booking-list.repository.js';
import { BookingSearchRepository } from './repositories/booking-search.repository.js';
import { BookingsReportRepository } from './repositories/bookings-report.repository.js';
import { BookingChangesRepository } from './repositories/booking-changes.repository.js';
import { BookingsRepository } from './repositories/bookings.repository.js';
import { BusyBlocksRepository } from './repositories/busy-blocks.repository.js';
import { CalendarRepository } from './repositories/calendar.repository.js';
import { CancelReasonsRepository } from './repositories/cancel-reasons.repository.js';
import { CatalogueBookingsRepository } from './repositories/catalogue-bookings.repository.js';
import { CaptchaVerifier, TurnstileVerifier } from './public/captcha-verifier.js';
import { ManageLink } from './public/manage-link.js';
import { OneActiveBooking } from './public/one-active-booking.js';
import { PublicBookingController } from './public/public-booking.controller.js';
import { PublicBookingCreate } from './public/public-booking-create.js';
import { PublicBookingView } from './public/public-booking-view.js';
import { PublicBookingReadController } from './public/public-booking-read.controller.js';
import { PublicBookingOptions } from './public/public-options.js';
import { PublicBranches } from './public/public-branches.js';
import { PublicLookups } from './public/public-lookups.js';
import { PublicOptionsCache } from './public/public-options-cache.js';
import { CustomerBookingsRepository } from './repositories/customer-bookings.repository.js';
import { CustomersRepository } from './repositories/customers.repository.js';

// Bounded context `booking` (ADR-001 · docs/engineering/module-map.md): Part 3 customers, bookings,
// cancel reasons, public booking. add-walkin-visit-checkout adds the customer identity function and
// the phone lookup; add-branch-management the count of a branch's open bookings, which people asks
// for through its BranchUsage registry (P1-RULE-09 · design D1) — people never imports booking.
// add-booking-cancel-reasons adds the cancel-reason master list and its base-seed step (design D1 · D3).
// add-website-management adds `BookingReads` (the bookings inside a closure — design D7).
// add-reports-operations adds report ⑨ (`booking/reports`), registered at module start.
// add-schedule-patterns adds `BookedBlocks`, the implementation of scheduling's `BookedBlocksPort` (design D1).
// add-staff-booking adds `BookingAccess` (the guard's resolver and loader) and the create route (design D2).
// add-booking-visit-start adds `Bookings` (peek, lockRow), `BookingLifecycle`, `BookingItemsForVisit` and the port
// `BookingVisitLookup` that delivery implements (design D1).
// add-booking-list adds the bookings list `GET /v1/bookings` (P3.BKG.01): `BookingList`, `BookingListView`, `BookingListRepository`.
// add-booking-calendar adds the calendar feed, P3.BKG.02 (`calendar/`: `CalendarFeed`, `CalendarFeedController`).
// add-booking-reschedule-cancel adds `changes/`: the reschedule planner, its preview and the two availability reads.
@Module({
  imports: [PlatformModule, PeopleModule, SchedulingModule, CatalogModule],
  controllers: [
    CustomersController,
    CancelReasonsController,
    BookingsController,
    BookingListController,
    BookingChangesController,
    MyBookingsController,
    PublicBookingReadController,
    PublicBookingController,
    CalendarFeedController,
  ],
  providers: [
    CustomersRepository,
    BookingsRepository,
    CustomerBookingsRepository,
    CustomerStats,
    CustomerTimeline,
    Customers,
    BookingReads,
    CancelReasonsRepository,
    CancelReasonSeed,
    CancelReasonReads,
    CancelReasonWrites,
    CancelReasons,
    BookedBlocks,
    Bookings,
    BookingLifecycle,
    BookingItemsForVisit,
    BookingVisitLookup,
    BookingAccess,
    BookingSearchRepository,
    ManageToken,
    BusyBlocksRepository,
    CalendarRepository,
    CalendarFeed,
    BookingItems,
    BookingNotifier,
    BookingCreate,
    BookingChangesRepository,
    ReschedulePlanner,
    BookingReschedule,
    BookingCancel,
    SlotRelease,
    ReschedulePreview,
    RescheduleReads,
    BookingDetails,
    MyBookings,
    BookingPricing,
    BookingTokenLock,
    BookingView,
    CatalogueBookingsRepository,
    BookingsForCatalogue,
    BookingList,
    BookingListView,
    BookingListRepository,
    BookingReplayInterceptor,
    FutureBookingWarnings,
    BookingsReportRepository,
    BookingsCustomersReport,
    BookingsCustomersExport,
    VisitCustomersRegistry,
    PublicBranches,
    PublicBookingOptions,
    PublicOptionsCache,
    PublicLookups,
    // add-public-booking-modal design D8: the bot check; an integration test replaces the binding with a fake.
    { provide: CaptchaVerifier, useClass: TurnstileVerifier },
    PublicBookingCreate,
    PublicBookingView,
    OneActiveBooking,
    ManageLink,
  ],
  exports: [
    Customers,
    BookingReads,
    CancelReasons,
    Bookings,
    BookingLifecycle,
    BookingItemsForVisit,
    BookingVisitLookup,
    BookingItems,
    BookingView,
    BookingsCustomersReport,
    VisitCustomersRegistry,
  ],
})
export class BookingModule implements OnModuleInit {
  constructor(
    private readonly usage: BranchUsage,
    private readonly bookings: BookingsRepository,
    private readonly codeTables: CodeTables,
    private readonly runner: TransactionRunner,
    private readonly cancelReasonSeed: CancelReasonSeed,
    private readonly closureBookings: ClosureBookings,
    private readonly reads: BookingReads,
    private readonly outsideShift: BookingsOutsideShift,
    private readonly blocks: BookedBlocks,
    private readonly access: BookingAccess,
    private readonly targets: TargetResolvers,
    private readonly orSelf: OrSelfResolvers,
    private readonly searchPorts: SearchPorts,
    private readonly customers: Customers,
    private readonly bookingSearch: BookingSearchRepository,
    private readonly statusWarnings: StatusWarnings,
    private readonly futureBookings: FutureBookingWarnings,
    private readonly reportRegistry: ReportRegistry,
    private readonly bookingsReport: BookingsCustomersReport,
    private readonly bookingsExport: BookingsCustomersExport,
    private readonly exportSources: ExportSources,
    private readonly catalogueBookings: CatalogueBookings,
    private readonly forCatalogue: BookingsForCatalogue,
    private readonly optionsCache: PublicOptionsCache,
    private readonly optionsHost: BookingOptionsCacheHost,
    private readonly notifier: BookingNotifier,
  ) {}

  onModuleInit(): void {
    // add-booking-config-warnings design D1: `catalog` declares the port, `booking` answers it.
    this.catalogueBookings.use(this.forCatalogue);
    // add-public-booking-modal design D4: the real `clear` of #61's port `BookingOptionsCache` (platform cannot import booking).
    this.optionsCache.bind(this.optionsHost);
    // Report ⑨ on the shell of `platform/reports` (add-reports-operations design D1).
    this.bookingsReport.register(this.reportRegistry);
    // add-reports-operations design D8: the export source of ⑨ (row 68's engine), the detail table of the screen.
    this.bookingsExport.register(this.exportSources);
    // add-staff-booking design D7: `booking.created` → the notification `booking.new` (after commit, best effort).
    this.notifier.register();
    // add-staff-booking design D2: the booking.selfCreate resolver and the loader of the entity routes.
    this.access.register(this.targets, this.orSelf);
    // add-schedule-patterns design D1: `scheduling` declares the port, `booking` implements it.
    this.outsideShift.use(this.blocks);
    // The bookings inside a closure (add-website-management design D7): platform asks through this port.
    this.closureBookings.use({
      bookedInRange: (range) => this.reads.bookedInRange(range),
      countBookedInRange: (range) => this.reads.countBookedInRange(range),
    });
    // add-global-search design D1: `platform` declares the ports, `booking` answers the customers and bookings groups.
    this.searchPorts.useCustomers({
      find: (db, query, scope, limit) => this.customers.search(db, query, scope, limit),
    });
    this.searchPorts.useBookings(this.bookingSearch);
    // add-employee-management design D7: the `future_bookings` warning of P1.EMP.08.
    this.statusWarnings.register((tx, ctx) => this.futureBookings.collect(tx, ctx));
    this.usage.register('open_bookings', (tx, branchId) => this.bookings.openAt(tx, branchId));
    // add-booking-cancel-reasons design D3: after people's 'base seed' (20) and the payment methods (30).
    this.codeTables.contribute('cancel reasons', 40, () =>
      this.runner.run((tx) => this.cancelReasonSeed.ensure(tx)),
    );
  }
}
