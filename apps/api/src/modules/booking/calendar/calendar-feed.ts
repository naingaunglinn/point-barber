import { Injectable } from '@nestjs/common';
import {
  type CalendarBookingDto,
  type CalendarBookingsQuery,
  type Locale,
  calendarBookingSchema,
  toMmtIso,
} from '@point/shared';

import { type ReadScope, inReadScope } from '../../../common/access/read-scope.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { Roster } from '../../scheduling/index.js';
import { servicesLabel } from '../bookings/services-label.js';
import {
  type CalendarRow,
  CalendarRepository,
  type ItemService,
} from '../repositories/calendar.repository.js';

// P3.BKG.02 — the calendar feed (add-booking-calendar design D3). One READ COMMITTED read, no lock: at most
// three booking queries and the roster read. The mapper is the one place that redacts (reading 8).

/** The label of a booking in a language; a service without `name_en` shows its Myanmar name (reading 6). */
const labelIn = (services: readonly ItemService[], locale: Locale): string | null =>
  servicesLabel(
    services.map((service) => ({
      name_mm: service.name_mm,
      name_en: service.name_en === '' ? null : service.name_en,
    })),
    locale,
  );

const byFeedOrder = (a: CalendarRow, b: CalendarRow): number =>
  a.block_starts_at.getTime() - b.block_starts_at.getTime() ||
  a.booked_employee_id.localeCompare(b.booked_employee_id) ||
  a.id.localeCompare(b.id);

@Injectable()
export class CalendarFeed {
  constructor(
    private readonly repository: CalendarRepository,
    private readonly roster: Roster,
  ) {}

  /**
   * The items of the range: the branch view (`branch_id`), or one employee's bookings (`employee_id` alone), in
   * `block_starts_at`, `booked_employee_id`, `id` order. A branch outside the read scope gives `[]` (API-PERM-03).
   */
  async read(
    db: Tx,
    query: CalendarBookingsQuery,
    access: { readonly readScope: ReadScope },
  ): Promise<CalendarBookingDto[]> {
    const rows =
      query.branch_id === undefined
        ? await this.barberView(db, query, access.readScope)
        : inReadScope(access.readScope, query.branch_id)
          ? await this.branchView(db, { ...query, branch_id: query.branch_id })
          : [];
    const whole = rows.filter((row) => inReadScope(access.readScope, row.branch_id));
    const names = await this.repository.serviceNames(
      db,
      whole.map((row) => row.id),
    );
    return [...rows].sort(byFeedOrder).map((row) => this.map(row, access.readScope, names));
  }

  /** Steps 1 and 2: Q1, the shown employees, Q2. */
  private async branchView(
    db: Tx,
    query: CalendarBookingsQuery & { readonly branch_id: string },
  ): Promise<CalendarRow[]> {
    const { branch_id: branchId, employee_id: employeeId, from, to } = query;
    const atBranch = await this.repository.atBranch(db, {
      branch_id: branchId,
      from,
      to,
      include_cancelled: query.include_cancelled,
      ...(employeeId === undefined ? {} : { employee_id: employeeId }),
    });
    const working = await this.roster.employeesWorking(db, {
      branch_id: branchId,
      from,
      to,
      ...(employeeId === undefined ? {} : { employee_id: employeeId }),
    });
    const shown = new Set([...working, ...atBranch.map((row) => row.booked_employee_id)]);
    const elsewhere = await this.repository.elsewhere(db, {
      branch_id: branchId,
      from,
      to,
      employee_ids: [...shown],
    });
    return [...atBranch, ...elsewhere];
  }

  private barberView(
    db: Tx,
    query: CalendarBookingsQuery,
    scope: ReadScope,
  ): Promise<CalendarRow[]> {
    const { employee_id: employeeId } = query;
    if (employeeId === undefined) return Promise.resolve([]);
    return this.repository.ofEmployee(db, {
      employee_id: employeeId,
      from: query.from,
      to: query.to,
      include_cancelled: query.include_cancelled,
      scope,
    });
  }

  /** Step 4: a booking at a branch outside the read scope keeps its block and nothing else. */
  private map(
    row: CalendarRow,
    scope: ReadScope,
    names: ReadonlyMap<string, readonly ItemService[]>,
  ): CalendarBookingDto {
    const block = {
      branch_id: row.branch_id,
      booked_employee_id: row.booked_employee_id,
      block_starts_at: toMmtIso(row.block_starts_at),
      block_ends_at: toMmtIso(row.block_ends_at),
    };
    if (!inReadScope(scope, row.branch_id)) {
      return calendarBookingSchema.parse({
        id: null,
        ...block,
        customer_name: null,
        starts_at: null,
        ends_at: null,
        status: null,
        channel: null,
        location_type: null,
        services_label_mm: null,
        services_label_en: null,
        redacted: true,
      });
    }
    const services = names.get(row.id) ?? [];
    // The schema checks the smallint codes of the row (status, channel, location) and refuses any extra member.
    return calendarBookingSchema.parse({
      id: row.id,
      ...block,
      customer_name: row.customer_name,
      starts_at: toMmtIso(row.starts_at),
      ends_at: toMmtIso(row.ends_at),
      status: row.status,
      channel: row.channel,
      location_type: row.location_type,
      services_label_mm: labelIn(services, 'my'),
      services_label_en: labelIn(services, 'en'),
      redacted: false,
    });
  }
}
