import { randomUUID } from 'node:crypto';

import { EmployeeStatus, LocationType, ServiceStatus } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { PrismaService } from '../../src/common/database/prisma.service.js';
import { type SeededApp } from '../helpers/seeded.js';
import { addPrice, priceBaseline } from '../helpers/prices.js';
import { storeSetting } from '../helpers/settings.js';
import { B3, HAIRCUT, KO_AUNG, KO_MIN, WINDOW, baseShifts } from './availability.js';

// add-availability-lookup design D10 — the catalogue, people and settings changes of the scenarios. Each
// change registers how to put the fixture back, so that the scenarios of one file do not leak into each
// other (`revert` runs in the reverse order). Rows a scenario adds are removed; `audit_events` is never touched.

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

export const SETTING_DEFAULTS = {
  'booking.slot_interval_minutes': 15,
  'booking.advance_window_days': 14,
  'home_service.travel_minutes': 30,
  'leave.half_day_cutoff_time': '13:00',
} as const;

export class Changes {
  private readonly undo: (() => Promise<void>)[] = [];

  constructor(
    private readonly s: SeededApp,
    private readonly prisma: PrismaService,
  ) {}

  private later(undo: () => Promise<void>): void {
    this.undo.push(undo);
  }

  /** Puts everything back: the changes in reverse, then the base rows of the window. */
  async revert(): Promise<void> {
    for (const undo of this.undo.splice(0).reverse()) await undo();
    // hard-delete: CG-TEST-09 — remove the bookings, leaves, closures and visits the scenario added
    await this.prisma.booking_items.deleteMany({});
    // hard-delete: CG-TEST-09 — remove the bookings the scenario added
    await this.prisma.bookings.deleteMany({});
    // hard-delete: CG-TEST-09 — remove the leaves the scenario added
    await this.prisma.leaves.deleteMany({});
    // hard-delete: CG-TEST-09 — remove the closures the scenario added
    await this.prisma.branch_closures.deleteMany({});
    // hard-delete: CG-TEST-09 — remove the visit sale lines the scenario added
    await this.prisma.sale_items.deleteMany({});
    // hard-delete: CG-TEST-09 — remove the visit sales the scenario added
    await this.prisma.sales.deleteMany({});
    // hard-delete: CG-TEST-09 — remove the visits the scenario added
    await this.prisma.visits.deleteMany({});
    await baseShifts(this.prisma);
  }

  async setting(key: keyof typeof SETTING_DEFAULTS, value: unknown): Promise<void> {
    await storeSetting(this.s, key, value);
    this.later(async () => {
      await storeSetting(this.s, key, SETTING_DEFAULTS[key]);
    });
  }

  async serviceBuffer(service: string, minutes: number): Promise<void> {
    const before = await this.prisma.services.findUniqueOrThrow({ where: { id: service } });
    await this.prisma.services.update({
      where: { id: service },
      data: { buffer_minutes: minutes },
    });
    this.later(async () => {
      await this.prisma.services.update({
        where: { id: service },
        data: { buffer_minutes: before.buffer_minutes },
      });
    });
  }

  async serviceStatus(service: string, status: number): Promise<void> {
    const before = await this.prisma.services.findUniqueOrThrow({ where: { id: service } });
    await this.prisma.services.update({ where: { id: service }, data: { status } });
    this.later(async () => {
      await this.prisma.services.update({
        where: { id: service },
        data: { status: before.status },
      });
    });
  }

  async employeeInactive(employee: string): Promise<void> {
    await this.prisma.employees.update({
      where: { id: employee },
      data: { status: EmployeeStatus.INACTIVE },
    });
    this.later(async () => {
      await this.prisma.employees.update({
        where: { id: employee },
        data: { status: EmployeeStatus.ACTIVE },
      });
    });
  }

  /** The employee's open assignment at the branch ends on `date` (inclusive). */
  async assignmentEnds(employee: string, branch: string, date: string): Promise<void> {
    await this.prisma.employee_branches.updateMany({
      where: { employee_id: employee, branch_id: branch, effective_to: null },
      data: { effective_to: day(date) },
    });
    this.later(async () => {
      await this.prisma.employee_branches.updateMany({
        where: { employee_id: employee, branch_id: branch },
        data: { effective_to: null },
      });
    });
  }

  async eligibilityEnds(employee: string, service: string, date: string): Promise<void> {
    await this.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: employee, branch_id: B3, service_id: service },
      data: { effective_to: day(date) },
    });
    this.later(async () => {
      await this.prisma.employee_service_eligibilities.updateMany({
        where: { employee_id: employee, branch_id: B3, service_id: service },
        data: { effective_to: null },
      });
    });
  }

  async homeAllowed(employee: string, service: string): Promise<void> {
    await this.prisma.employee_service_eligibilities.updateMany({
      where: { employee_id: employee, branch_id: B3, service_id: service },
      data: { home_allowed: true },
    });
    this.later(async () => {
      await this.prisma.employee_service_eligibilities.updateMany({
        where: { employee_id: employee, branch_id: B3, service_id: service },
        data: { home_allowed: false },
      });
    });
  }

  /** The B3 Haircut branch cell becomes 8,000 with `minutes` from `from` (the old cell ends the day before). */
  async branchCell(minutes: number, from: string): Promise<void> {
    const restore = await priceBaseline(this.prisma);
    this.later(restore);
    await this.prisma.service_prices.updateMany({
      where: {
        branch_id: B3,
        service_id: HAIRCUT,
        employee_id: null,
        service_variant_id: null,
        location_type: LocationType.BRANCH,
        archived_at: null,
        effective_to: null,
      },
      data: { effective_to: new Date(day(from).getTime() - 86_400_000) },
    });
    await addPrice(this.prisma, {
      service_id: HAIRCUT,
      amount: 8000n,
      duration_minutes: minutes,
      from,
    });
  }

  /** Ko Aung's own Haircut row at B3 (10,000) takes `minutes`. */
  async ownCell(employee: string, minutes: number): Promise<void> {
    const restore = await priceBaseline(this.prisma);
    this.later(restore);
    await this.prisma.service_prices.updateMany({
      where: { branch_id: B3, service_id: HAIRCUT, employee_id: employee, archived_at: null },
      data: { duration_minutes: minutes },
    });
  }

  /**
   * "Kids haircut" of D10: sold at B3 for 20 minutes with a 5-minute buffer, Ko Min eligible from
   * `2026-09-01`, its B3 Shop price 5,000 from `priceFrom` (never priced when null). A new service per call.
   */
  async kidsHaircut(priceFrom: string | null): Promise<string> {
    const id = randomUUID();
    const company = await this.prisma.companies.findFirstOrThrow({ select: { id: true } });
    await this.prisma.services.create({
      data: {
        id,
        company_id: company.id,
        category_id: FIXTURE_IDS.serviceCategories.SERVICES,
        name_mm: `ကလေးဆံပင်ညှပ် ${id}`,
        name_en: `Kids haircut ${id}`,
        pricing_mode: 1,
        buffer_minutes: 5,
        sort_order: 9,
        status: ServiceStatus.ACTIVE,
      },
    });
    await this.prisma.branch_services.create({
      data: {
        id: randomUUID(),
        branch_id: B3,
        service_id: id,
        duration_minutes: 20,
        status: ServiceStatus.ACTIVE,
      },
    });
    await this.prisma.employee_service_eligibilities.create({
      data: {
        id: randomUUID(),
        employee_id: KO_MIN,
        branch_id: B3,
        service_id: id,
        home_allowed: false,
        effective_from: day('2026-09-01'),
      },
    });
    if (priceFrom !== null) {
      await addPrice(this.prisma, { service_id: id, amount: 5000n, from: priceFrom });
    }
    return id;
  }
}

export { KO_AUNG, KO_MIN, WINDOW };
