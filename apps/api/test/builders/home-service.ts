import { randomUUID } from 'node:crypto';

import { LocationType } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import type { SeededApp } from '../helpers/seeded.js';
import { storeSetting } from '../helpers/settings.js';

// add-home-service-visits task 1.6 (design D10) — the SQL test builders of the HOME scenarios: the fee setting, a
// `home_allowed` window, a Home price row. Test data only (spec-fixtures §10.5): B3's fee 6,000, Ko Aung's Haircut
// `home_allowed` from 2026-09-01.
const { branches, employees, services } = FIXTURE_IDS;

const day = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** The fee setting: the company value and / or B3's own (the branch value wins, P2-RULE-05). */
export async function homeServiceSettings(
  s: SeededApp,
  fee: { readonly company?: number; readonly b3?: number },
): Promise<void> {
  const key = 'home_service.transport_fee_amount';
  if (fee.company !== undefined) await storeSetting(s, key, fee.company);
  if (fee.b3 !== undefined) await storeSetting(s, key, fee.b3, { branchId: branches.B3 });
}

/**
 * `home_allowed` for (employee, B3, service) in the window: the pair's one fixture row is changed (one open row
 * per pair — `eligibility_one_open`), or a row is made when the pair has none. `to` null = open.
 */
export async function homeAllowed(
  s: SeededApp,
  employee: keyof typeof employees,
  service: keyof typeof services,
  window: { readonly from?: string; readonly to?: string | null } = {},
): Promise<void> {
  const where = {
    employee_id: employees[employee],
    branch_id: branches.B3,
    service_id: services[service],
    archived_at: null,
  };
  const data = {
    home_allowed: true,
    effective_from: day(window.from ?? '2026-09-01'),
    effective_to: window.to === undefined || window.to === null ? null : day(window.to),
  };
  const row = await s.prisma.employee_service_eligibilities.findFirst({ where });
  if (row === null)
    await s.prisma.employee_service_eligibilities.create({
      data: { id: randomUUID(), ...where, ...data },
    });
  else await s.prisma.employee_service_eligibilities.update({ where: { id: row.id }, data });
}

/** A Home price row of the service at B3 from `from`, open-ended; returns the row id (the caller removes it). */
export async function homePriceRow(
  s: SeededApp,
  service: keyof typeof services,
  amount: bigint,
  from: string,
): Promise<string> {
  const id = randomUUID();
  await s.prisma.service_prices.create({
    data: {
      id,
      branch_id: branches.B3,
      service_id: services[service],
      location_type: LocationType.HOME,
      price_amount: amount,
      effective_from: day(from),
    },
  });
  return id;
}
