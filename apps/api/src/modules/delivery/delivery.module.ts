import { Module, type OnModuleInit } from '@nestjs/common';

import { OrSelfResolvers, TargetResolvers } from '../../common/access/resolvers.js';

import { BookingModule, BookingVisitLookup } from '../booking/index.js';
import { CashClosingModule } from '../cash-closing/index.js';
import { CatalogModule } from '../catalog/index.js';
import { InventoryModule } from '../inventory/index.js';
import { PayrollModule } from '../payroll/index.js';
import { PeopleModule } from '../people/index.js';
import { DashboardRegistry, PlatformModule } from '../platform/index.js';
import { SalesModule, VisitsRegistry } from '../sales/index.js';
import {
  EvidenceVisitsRegistry,
  SchedulingModule,
  VisitBusyRegistry,
} from '../scheduling/index.js';
import { DeliveryDashboard } from './dashboard/delivery-dashboard.js';
import { VisitsRepository } from './repositories/visits.repository.js';
import { DeliveryBookingVisits } from './visits/delivery-booking-visits.js';
import { DeliveryVisitsPort } from './visits/delivery-visits-port.js';
import { VisitAccess } from './visits/visit-access.js';
import { VisitEventCollector } from './visits/visit-event-collector.js';
import { VisitList } from './visits/visit-list.js';
import { VisitBusy } from './visits/visit-busy.js';
import { VisitView } from './visits/visit-view.js';
import { VisitsController } from './visits/visits.controller.js';
import { Visits } from './visits/visits.js';

// Bounded context `delivery` (ADR-001 · docs/engineering/module-map.md): Part 4 visits. It imports
// sales (START creates the sale; COMPLETE and INCOMPLETE lock and change it) and implements sales'
// VisitsPort, registered at start-up, so there is no import cycle (design D1). add-booking-visit-start makes it
// import booking (the booking row lock and status) and implement booking's BookingVisitPort. Its entity loaders and
// actor sets join the access registries the same way (design D2).
@Module({
  imports: [
    PlatformModule,
    PeopleModule,
    CashClosingModule,
    PayrollModule,
    SalesModule,
    InventoryModule,
    BookingModule,
    CatalogModule,
    SchedulingModule,
  ],
  controllers: [VisitsController],
  providers: [
    VisitsRepository,
    VisitView,
    VisitList,
    VisitEventCollector,
    Visits,
    DeliveryVisitsPort,
    DeliveryBookingVisits,
    VisitAccess,
    VisitBusy,
    DeliveryDashboard,
  ],
  exports: [Visits],
})
export class DeliveryModule implements OnModuleInit {
  constructor(
    private readonly registry: VisitsRegistry,
    private readonly evidence: EvidenceVisitsRegistry,
    private readonly visits: Visits,
    private readonly port: DeliveryVisitsPort,
    private readonly bookingLookup: BookingVisitLookup,
    private readonly bookingVisits: DeliveryBookingVisits,
    private readonly access: VisitAccess,
    private readonly targets: TargetResolvers,
    private readonly orSelf: OrSelfResolvers,
    private readonly busy: VisitBusy,
    private readonly visitBusy: VisitBusyRegistry,
    private readonly dashboards: DashboardRegistry,
    private readonly deliveryDashboard: DeliveryDashboard,
  ) {}

  onModuleInit(): void {
    // add-dashboards design D2: the caller's current visit and finished count on *My day*.
    this.deliveryDashboard.register(this.dashboards);
    this.registry.use(this.port);
    // add-attendance-records design D1: the evidence panel's visits (P5.ATR.07) — scheduling declares the port.
    this.evidence.use({ evidenceOf: (db, query) => this.visits.evidenceOf(db, query) });
    // add-booking-visit-start design D1: `booking` declares the port, `delivery` answers it.
    this.bookingLookup.use(this.bookingVisits);
    // add-availability-lookup design D1: `scheduling` declares the port, `delivery` implements it.
    this.visitBusy.use(this.busy);
    this.access.register(this.targets, this.orSelf);
  }
}
