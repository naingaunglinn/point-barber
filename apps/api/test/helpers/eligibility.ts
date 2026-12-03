import { randomUUID } from 'node:crypto';

import { ServiceStatus, businessDateOf } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';
import type { Response } from 'supertest';

import type { SeededApp } from './seeded.js';
import { type WalkinHttp, walkinHttp } from './walkin-http.js';

// add-service-eligibility — the test tools of the P2.ELG.01 – 03 integration tests: the three endpoints as
// the staff app calls them, the rows of one pair as the database holds them, and a reset that puts the
// fixture rows (module 070) back between tests. Monday 05/Oct/2026 at B3 (spec-fixtures §2 – §3).
export const { B1, B2, B3 } = FIXTURE_IDS.branches;
export const { HAIRCUT, SHAVE, HAIR_WASH, HAIR_COLOUR } = FIXTURE_IDS.services;
/** E001 U Kyaw Zin · E002 Ma Hnin · E003 Ko Zaw · E004 Ko Aung · E005 Ko Min · E006 Ko Htet · E009 Ko Naing · E008 Ma Thida. */
export const EMP = FIXTURE_IDS.employees;
export const TODAY = '2026-10-05';
export const mmt = (local: string): Date => new Date(`${local}+06:30`);

export interface PairRow {
  readonly id: string;
  readonly effective_from: string;
  readonly effective_to: string | null;
  readonly home_allowed: boolean;
  readonly archived_at: Date | null;
  readonly updated_at: Date;
}

const dateOf = (value: Date | null): string | null =>
  value === null ? null : businessDateOf(value);

export function eligibilityTools(s: SeededApp) {
  const api: WalkinHttp = walkinHttp(s);
  const fixtureRows = s.prisma.employee_service_eligibilities.findMany();
  return {
    api,
    matrix: (
      who: Parameters<WalkinHttp['get']>[0],
      branch: string,
      query = '',
    ): Promise<Response> => api.get(who, `/branches/${branch}/eligibilities${query}`),
    set: (who: Parameters<WalkinHttp['get']>[0], branch: string, body: object): Promise<Response> =>
      api.post(who, `/branches/${branch}/eligibilities/set`, body),
    rowsOf: (
      who: Parameters<WalkinHttp['get']>[0],
      employee: string,
      query = '',
    ): Promise<Response> => api.get(who, `/employees/${employee}/eligibilities${query}`),
    /** Every row of the pair, archived ones included, oldest first. */
    async pair(employee: string, service: string, branch = B3): Promise<PairRow[]> {
      const rows = await s.prisma.employee_service_eligibilities.findMany({
        where: { employee_id: employee, branch_id: branch, service_id: service },
        orderBy: [{ effective_from: 'asc' }, { created_at: 'asc' }],
      });
      return rows.map((row) => ({
        id: row.id,
        effective_from: dateOf(row.effective_from) ?? '',
        effective_to: dateOf(row.effective_to),
        home_allowed: row.home_allowed,
        archived_at: row.archived_at,
        updated_at: row.updated_at,
      }));
    },
    rowCount: () => s.prisma.employee_service_eligibilities.count(),
    auditCount: () => s.prisma.audit_events.count({ where: { action: 'eligibility.set' } }),
    /** The fixture rows of module 070 as they were seeded: every other row is removed. */
    async reset(): Promise<void> {
      const original = await fixtureRows;
      // hard-delete: CG-TEST-09 — test set-up: the fixture eligibility rows are restored between tests, so the rows a test wrote are removed
      await s.prisma.employee_service_eligibilities.deleteMany();
      // The eligibility scenarios are about the three simple services; the options service Hair colour of fixture
      // module 110 (add-option-services) is switched off at B3, so the matrix leaves it, and its rows are left out.
      await s.prisma.employee_service_eligibilities.createMany({
        data: original.filter((row) => row.service_id !== HAIR_COLOUR),
      });
      await s.prisma.branch_services.updateMany({
        where: { branch_id: B3, service_id: HAIR_COLOUR },
        data: { status: ServiceStatus.INACTIVE },
      });
    },
    /** Switches a service off (or on) at a branch — the matrix leaves it, its rows stay. */
    setSold: (branch: string, service: string, sold: boolean) =>
      s.prisma.branch_services.update({
        where: { branch_id_service_id: { branch_id: branch, service_id: service } },
        data: { status: sold ? ServiceStatus.ACTIVE : ServiceStatus.INACTIVE },
      }),
    /** A row written directly, as the scenarios that start from an existing history need. */
    async seedRow(row: {
      employee: string;
      service: string;
      branch?: string;
      from: string;
      to?: string;
      home?: boolean;
    }): Promise<string> {
      const id = randomUUID();
      await s.prisma.employee_service_eligibilities.create({
        data: {
          id,
          employee_id: row.employee,
          branch_id: row.branch ?? B3,
          service_id: row.service,
          home_allowed: row.home ?? false,
          effective_from: new Date(`${row.from}T00:00:00Z`),
          effective_to: row.to === undefined ? null : new Date(`${row.to}T00:00:00Z`),
        },
      });
      return id;
    },
  };
}

export type EligibilityTools = ReturnType<typeof eligibilityTools>;
export const item = (employee: string, service: string, eligible = true, home?: boolean) => ({
  employee_id: employee,
  service_id: service,
  eligible,
  ...(home === undefined ? {} : { home_allowed: home }),
});
