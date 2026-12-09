import { Module, type OnModuleInit } from '@nestjs/common';

import { CashClosingModule } from '../cash-closing/index.js';
import { PrismaService } from '../../common/database/prisma.service.js';
import { EligibilityFilter, PeopleModule } from '../people/index.js';
import { PlatformModule, WebsiteCatalog } from '../platform/index.js';
import { CatalogAdminController } from './catalog-admin.controller.js';
import { CatalogController } from './catalog.controller.js';
import { CatalogOptionsController } from './catalog-options.controller.js';
import { EligibilityController } from './eligibility.controller.js';
import { EligibilityLock } from './eligibility/eligibility-lock.js';
import { EligibilityMatrixReader } from './eligibility/eligibility-matrix.js';
import { EligibilityWriter } from './eligibility/eligibility-writer.js';
import { EligibleEmployees } from './eligibility/eligible-employees.js';
import { EmployeeEligibilities } from './eligibility/employee-eligibilities.js';
import { BookingWarningReads } from './bookings/booking-warning-reads.js';
import { CatalogueBookings } from './bookings/catalogue-bookings.port.js';
import { CatalogueAnnouncer } from './catalogue-announcer.js';
import { CatalogueOrder } from './catalogue-order.js';
import { CategoryWrites } from './category-writes/category-writes.js';
import { CategoryWritesRepository } from './repositories/category-writes.repository.js';
import { Eligibility } from './eligibility/eligibility.js';
import { ServiceOptions } from './options/service-options.js';
import { ServiceOptionsWrites } from './options/service-options-writes.js';
import { VariantCells } from './options/variant-cells.js';
import { VariantLabels } from './options/variant-labels.js';
import { PriceGridReader } from './prices/price-grid-reader.js';
import { PriceCopy } from './prices/price-copy.js';
import { PriceGridWriter } from './prices/price-grid-writer.js';
import { PriceWithdraw } from './prices/price-withdraw.js';
import { PricesController } from './prices/prices.controller.js';
import { PriceQuote } from './price-quote/price-quote.js';
import { PriceGridRepository } from './repositories/price-grid.repository.js';
import { PriceWriteRepository } from './repositories/price-write.repository.js';
import { CatalogRepository } from './repositories/catalog.repository.js';
import { OptionsRepository } from './repositories/options.repository.js';
import { EligibilityRepository } from './repositories/eligibility.repository.js';
import { ServiceListRepository } from './repositories/service-list.repository.js';
import { PriceRows } from './prices/price-rows.js';
import { ServiceWritesRepository } from './repositories/service-writes.repository.js';
import { ServiceWrites } from './service-writes/service-writes.js';
import { ServiceCatalog } from './service-list/service-catalog.js';
import { HomeService, PublicCatalog } from './public-catalog/public-catalog.js';
import { PublicCatalogRepository } from './repositories/public-catalog.repository.js';
import { ServiceDetail } from './service-detail/service-detail.js';
import { PilotCatalogue } from './pilot/pilot-catalogue.js';

// Bounded context `catalog` (ADR-001 · docs/engineering/module-map.md): Part 2 service categories,
// services, options, prices, eligibility. add-walkin-visit-checkout adds the price quote, the
// eligibility lookup and the operational reads of the POS; add-service-eligibility the matrix, the bulk
// set and an employee's rows (P2.ELG.01 – 03).
@Module({
  imports: [PlatformModule, PeopleModule, CashClosingModule],
  controllers: [
    CatalogController,
    CatalogAdminController,
    CatalogOptionsController,
    EligibilityController,
    PricesController,
  ],
  providers: [
    CatalogRepository,
    CatalogueAnnouncer,
    CatalogueBookings,
    BookingWarningReads,
    CatalogueOrder,
    CategoryWrites,
    CategoryWritesRepository,
    ServiceListRepository,
    OptionsRepository,
    ServiceOptions,
    ServiceOptionsWrites,
    VariantCells,
    VariantLabels,
    PriceGridReader,
    PriceGridRepository,
    PriceGridWriter,
    PriceCopy,
    PriceWithdraw,
    PriceWriteRepository,
    PriceRows,
    ServiceWritesRepository,
    ServiceWrites,
    PriceQuote,
    Eligibility,
    EligibilityRepository,
    EligibilityLock,
    EligibilityMatrixReader,
    EligibilityWriter,
    EmployeeEligibilities,
    EligibleEmployees,
    ServiceCatalog,
    ServiceDetail,
    PilotCatalogue,
    PublicCatalogRepository,
    PublicCatalog,
    HomeService,
  ],
  exports: [
    CatalogueBookings,
    PriceQuote,
    Eligibility,
    ServiceCatalog,
    ServiceDetail,
    ServiceOptions,
    PilotCatalogue,
    PublicCatalog,
    HomeService,
    VariantLabels,
  ],
})
export class CatalogModule implements OnModuleInit {
  constructor(
    private readonly websiteCatalog: WebsiteCatalog,
    private readonly serviceCatalog: ServiceCatalog,
    private readonly publicCatalog: PublicCatalog,
    private readonly homeService: HomeService,
    private readonly prisma: PrismaService,
    private readonly eligibilityFilter: EligibilityFilter,
    private readonly eligibleEmployees: EligibleEmployees,
  ) {}

  onModuleInit(): void {
    // The employee picker of `people` filters by eligibility through this port (add-service-prices D1 / D8).
    this.eligibilityFilter.use((db, key) => this.eligibleEmployees.keep(db, key));
    // The website management counts the services shown on the site (add-website-management design D1).
    this.websiteCatalog.use({
      countOnWebsite: () => this.serviceCatalog.countOnWebsite(this.prisma),
      servicesForSite: () => this.publicCatalog.servicesForSite(this.prisma),
      branchServices: (query) => this.publicCatalog.branchServices(this.prisma, query),
      homeAvailableAt: (query) => this.homeService.availableAt(this.prisma, query),
    });
  }
}
