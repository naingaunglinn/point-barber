import { Injectable } from '@nestjs/common';
import { BranchStatus, EmployeeStatus, ServiceCategoryStatus, ServiceStatus } from '@point/shared';

import type { Tx } from '../../../common/database/transaction-runner.js';
import { READ_ROW_CEILING, assertWithinCeiling } from '../../../common/limits.js';

// The catalogue rows the public site reads (add-public-website-pages design D1 · P8.PUB.01 / 03): the
// ACTIVE services with `show_on_website`, in catalogue order, and where they are sold. Rows are selected
// member by member — no staff-only column is ever read (API-PUB-02).

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** The ACTIVE, non-archived service with an ACTIVE, non-archived category (the public filter). */
const shown = {
  status: ServiceStatus.ACTIVE,
  archived_at: null,
  show_on_website: true,
  service_categories: { status: ServiceCategoryStatus.ACTIVE, archived_at: null },
} as const;

/** Catalogue order (owner S7): category, then service. */
const catalogueOrder = [
  { service_categories: { sort_order: 'asc' } },
  { service_categories: { name_mm: 'asc' } },
  { sort_order: 'asc' },
  { name_mm: 'asc' },
  { id: 'asc' },
] as const;

const serviceSelect = {
  id: true,
  name_mm: true,
  name_en: true,
  pricing_mode: true,
  public_description_mm: true,
  public_description_en: true,
  image_attachment_id: true,
  service_categories: { select: { id: true, name_mm: true, name_en: true } },
} as const;

@Injectable()
export class PublicCatalogRepository {
  /** The services sold at one or more ACTIVE public branches, with the duration at each. */
  async sitServices(db: Tx) {
    const rows = await db.services.findMany({
      where: {
        ...shown,
        branch_services: {
          some: {
            status: ServiceStatus.ACTIVE,
            branches: { status: BranchStatus.ACTIVE, is_public: true },
          },
        },
      },
      orderBy: [...catalogueOrder],
      take: READ_ROW_CEILING + 1,
      select: {
        ...serviceSelect,
        branch_services: {
          where: {
            status: ServiceStatus.ACTIVE,
            branches: { status: BranchStatus.ACTIVE, is_public: true },
          },
          select: { duration_minutes: true },
        },
      },
    });
    return assertWithinCeiling(rows, 'PublicCatalog.servicesForSite');
  }

  /** The services sold at the branch with their option groups and variants. */
  async branchSold(db: Tx, branchId: string) {
    const rows = await db.services.findMany({
      where: {
        ...shown,
        branch_services: { some: { branch_id: branchId, status: ServiceStatus.ACTIVE } },
      },
      orderBy: [...catalogueOrder],
      take: READ_ROW_CEILING + 1,
      select: {
        ...serviceSelect,
        branch_services: {
          where: { branch_id: branchId, status: ServiceStatus.ACTIVE },
          select: { duration_minutes: true },
        },
        service_option_groups: {
          where: { archived_at: null },
          orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            name_mm: true,
            name_en: true,
            service_option_values: {
              where: { archived_at: null },
              orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
              select: { id: true, name_mm: true, name_en: true },
            },
          },
        },
        service_variants: {
          where: { archived_at: null },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            service_variant_values: { select: { option_value_id: true } },
          },
        },
      },
    });
    return assertWithinCeiling(rows, 'PublicCatalog.branchServices');
  }

  /**
   * The services the booking modal can offer at the branch (add-public-booking-modal design D4 · P3.PUB.01): ACTIVE,
   * non-archived, of an ACTIVE, non-archived category, with an ACTIVE `branch_services` row — whatever
   * `show_on_website` says — in catalogue order, with option groups and variants. Bounded by `take`
   * (CG-PERF-02 · `PUBLIC_OPTIONS_MAX_ROWS`); the caller logs a capped read.
   */
  async bookableAt(db: Tx, branchId: string, take: number) {
    return db.services.findMany({
      where: {
        status: ServiceStatus.ACTIVE,
        archived_at: null,
        service_categories: { status: ServiceCategoryStatus.ACTIVE, archived_at: null },
        branch_services: { some: { branch_id: branchId, status: ServiceStatus.ACTIVE } },
      },
      orderBy: [...catalogueOrder],
      take,
      select: {
        id: true,
        name_mm: true,
        name_en: true,
        pricing_mode: true,
        public_description_mm: true,
        public_description_en: true,
        image_attachment_id: true,
        service_categories: {
          select: { id: true, name_mm: true, name_en: true, sort_order: true },
        },
        service_option_groups: {
          where: { archived_at: null },
          orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            name_mm: true,
            name_en: true,
            service_option_values: {
              where: { archived_at: null },
              orderBy: [{ sort_order: 'asc' }, { id: 'asc' }],
              select: { id: true, name_mm: true, name_en: true },
            },
          },
        },
        service_variants: {
          where: { archived_at: null },
          orderBy: { id: 'asc' },
          select: { id: true, service_variant_values: { select: { option_value_id: true } } },
        },
      },
    });
  }

  /** Per service id: a barber assigned here and eligible with `home_allowed` on `date` exists. */
  async homeEligibleServiceIds(db: Tx, branchId: string, date: string): Promise<Set<string>> {
    const rows = await db.employee_service_eligibilities.findMany({
      where: {
        branch_id: branchId,
        home_allowed: true,
        archived_at: null,
        effective_from: { lte: day(date) },
        OR: [{ effective_to: null }, { effective_to: { gte: day(date) } }],
        services: { status: ServiceStatus.ACTIVE, archived_at: null },
        branch_services: { status: ServiceStatus.ACTIVE },
        employees: {
          status: EmployeeStatus.ACTIVE,
          employee_branches: {
            some: {
              branch_id: branchId,
              effective_from: { lte: day(date) },
              OR: [{ effective_to: null }, { effective_to: { gte: day(date) } }],
            },
          },
        },
      },
      distinct: ['service_id'],
      take: READ_ROW_CEILING + 1,
      select: { service_id: true },
    });
    return new Set(
      assertWithinCeiling(rows, 'HomeService.availableAt').map((row) => row.service_id),
    );
  }
}
