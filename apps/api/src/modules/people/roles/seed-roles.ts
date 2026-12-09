import { Injectable } from '@nestjs/common';
import {
  BARBER_BOOKING_CODES,
  BARBER_PART3_CUSTOMER_CODES,
  BARBER_PART4_CODES,
  MANAGER_CLOSING_CODES,
  MANAGER_ATTENDANCE_CODES,
  MANAGER_AUDIT_CODES,
  MANAGER_ATTENDANCE_QR_CODES,
  MANAGER_BOOKING_CODES,
  MANAGER_ELIGIBILITY_CODES,
  MANAGER_LEAVE_CODES,
  BARBER_PART6_STOCK_CODES,
  MANAGER_PART2_SERVICE_CODES,
  MANAGER_PART3_CUSTOMER_CODES,
  MANAGER_PART4_CODES,
  MANAGER_PART6_CATALOGUE_CODES,
  MANAGER_PART6_COUNT_CODES,
  MANAGER_PRICE_CODES,
  MANAGER_PART7_EXPENSE_INCOME_CODES,
  MANAGER_PART6_PURCHASE_CODES,
  MANAGER_PART6_STOCK_CODES,
  MANAGER_PART7_CASHOUT_CODES,
  MANAGER_PART7_PNL_CODES,
  MANAGER_REPORT_CODES,
  MANAGER_PART6_TRANSFER_CODES,
  MANAGER_SCHEDULE_CODES,
  MANAGER_WEBSITE_CODES,
} from '@point/shared';

import { Clock } from '../../../common/clock/clock.js';
import type { Tx } from '../../../common/database/transaction-runner.js';
import { uuidV7 } from '../../../common/http/uuid-v7.js';
import { Audit } from '../../platform/index.js';
import { CompanyRepository } from '../repositories/company.repository.js';

// The seed roles (D-ROLE-09 · ADR-011 · ADR-012 · Part 1 §10 · design D10): on the first start of a
// company that has no role at all — archived ones count, so a role the admin renamed or archived is
// never re-created — Admin gets every code, Manager the six codes whose Part 1 seed entry names
// Manager (the two "Manager if the owner wants" codes are not seeded — owner sheet record R2) and the
// Part 4 codes of its seed entry, Barber the two Part 4 codes of its own (add-walkin-visit-checkout
// task 1.4); Manager also the two Part 2 schedule codes, Barber none (add-schedule-patterns task 1.3),
// and the two Part 2 service codes (add-service-catalogue task 1.3). Scope is not part of a role.
// Names: fixtures §2 and the brief's copy table (owner answer S18).
// add-customer-management task 1.3 adds the Part 3 customer codes of both (Part 3 §7);
// add-website-management task 1.2 the two Part 8 website codes of the Manager, none of the Barber;
// add-product-catalogue task 1.3 the two Part 6 codes `product.view` and `supplier.view` of the Manager;
// add-daily-closing task 1.2 the two Part 7 codes `closing.view` and `closing.close` of the Manager.
// add-service-eligibility task 1.2 the two Part 2 eligibility codes of the Manager, none of the Barber.
// add-product-catalogue task 1.3 the two Part 6 codes `product.view` and `supplier.view` of the Manager.
// add-attendance-clock task 1.2 the two Part 5 codes `attendance_qr.view` and `attendance_qr.create` of the Manager.

/** Part 1 §10 entries whose seed names Manager without a condition. */
export const MANAGER_SEED_CODES = [
  'branch.view',
  'employee.view',
  'employee.rating_update',
  'role.assign',
  'settings.view',
  'settings.update',
] as const;

/** Part 8 §14 — `audit.view` of the Manager (D-AUD-01); the Barber holds none (packages/shared — fixture module 350). */
export const MANAGER_AUDIT_SEED_CODES = MANAGER_AUDIT_CODES;
/** Part 5 §14 — the four `attendance.*` codes of the Manager; the Barber holds none (packages/shared — fixture module 340). */
export const MANAGER_ATTENDANCE_SEED_CODES = MANAGER_ATTENDANCE_CODES;
/** Part 5 §14 — `attendance_qr.view`, `attendance_qr.create` (packages/shared — the fixture module 330 reads it). */
export const MANAGER_ATTENDANCE_QR_SEED_CODES = MANAGER_ATTENDANCE_QR_CODES;
/** Part 2 §12 (packages/shared — the fixture module 100 reads the same list). */
export const MANAGER_PART2_SEED_CODES = MANAGER_PART2_SERVICE_CODES;
/** Part 2 §12 — `price.view` (packages/shared — the fixture module 140 reads it). */
export const MANAGER_PRICE_SEED_CODES = MANAGER_PRICE_CODES;
/** Part 6 §10 — `product.view`, `supplier.view` (packages/shared — the fixture module 190 reads it). */
export const MANAGER_PART6_SEED_CODES = MANAGER_PART6_CATALOGUE_CODES;
/** Part 7 §10 — the six view / create / update codes of the two ledgers (packages/shared). */
export const MANAGER_PART7_SEED_CODES = MANAGER_PART7_EXPENSE_INCOME_CODES;
/** Part 6 §10 — the four `stock.*` codes of the Manager and `stock.usage` of the Barber (D-STK-04). */
export const MANAGER_PART6_STOCK_SEED_CODES = MANAGER_PART6_STOCK_CODES;
export const BARBER_PART6_STOCK_SEED_CODES = BARBER_PART6_STOCK_CODES;
/** Part 7 §10 — the five `cashout.*` codes of the Manager (packages/shared — the fixture module 210 reads it). */
export const MANAGER_PART7_CASHOUT_SEED_CODES = MANAGER_PART7_CASHOUT_CODES;
/** Part 7 §10 — `pnl.view` of the Manager (add-pnl task 1.2); the Barber holds none. */
export const MANAGER_PART7_PNL_SEED_CODES = MANAGER_PART7_PNL_CODES;
/** Part 6 §10 — `stock.count` of the Manager; the Barber holds none (owner D9). */
export const MANAGER_PART6_COUNT_SEED_CODES = MANAGER_PART6_COUNT_CODES;
/** Part 6 §10 — the four CRUD `purchase.*` codes of the Manager, not `purchase.post` (owner D2); the Barber holds none. */
export const MANAGER_PART6_PURCHASE_SEED_CODES = MANAGER_PART6_PURCHASE_CODES;
/** Part 8 §14 — the five `report_*.view` codes of the Manager (add-reports-sales task 1.2); the Barber holds none. */
export const MANAGER_REPORT_SEED_CODES = MANAGER_REPORT_CODES;
/** Part 6 §10 — the six `transfer.*` codes of the Manager; the Barber holds none (owner D4). */
export const MANAGER_PART6_TRANSFER_SEED_CODES = MANAGER_PART6_TRANSFER_CODES;
/** Part 2 §12 — the five `leave.*` codes of the Manager; the Barber holds none (packages/shared — fixture module 160). */
export const MANAGER_LEAVE_SEED_CODES = MANAGER_LEAVE_CODES;
/** Part 4 §9 (packages/shared — the fixture module 090 reads the same lists). */
export const MANAGER_PART4_SEED_CODES = MANAGER_PART4_CODES;
export const BARBER_SEED_CODES = BARBER_PART4_CODES;
/** Part 3 §7 — the four `booking.*` codes of the Manager and `booking.view` of the Barber (fixture module 180). */
export const MANAGER_BOOKING_SEED_CODES = MANAGER_BOOKING_CODES;
export const BARBER_BOOKING_SEED_CODES = BARBER_BOOKING_CODES;
/** Part 3 §7 (packages/shared — the fixture module 170 reads the same lists). */
export const MANAGER_PART3_SEED_CODES = MANAGER_PART3_CUSTOMER_CODES;
export const BARBER_PART3_SEED_CODES = BARBER_PART3_CUSTOMER_CODES;

/** Part 2 §12 — the four `schedule.*` codes (packages/shared — the fixture module 310 reads it). */
export const MANAGER_SCHEDULE_SEED_CODES = MANAGER_SCHEDULE_CODES;

/** Part 7 §10 — `closing.view`, `closing.close` (packages/shared). */
export const MANAGER_CLOSING_SEED_CODES = MANAGER_CLOSING_CODES;
/** Part 2 §12 — `eligibility.view`, `eligibility.update` (packages/shared — the fixture module 130 reads it). */
export const MANAGER_ELIGIBILITY_SEED_CODES = MANAGER_ELIGIBILITY_CODES;

/** Part 8 §14 — `website.view`, `website.update` (packages/shared). */
export const MANAGER_WEBSITE_SEED_CODES = MANAGER_WEBSITE_CODES;

/** The three seed roles; the dev-seed test derives the role_permissions it expects from them. */
export const SEED_ROLES = [
  { name_en: 'Admin', name_mm: 'အက်ဒမင်', codes: 'all' },
  {
    name_en: 'Manager',
    name_mm: 'မန်နေဂျာ',
    codes: [
      ...MANAGER_SEED_CODES,
      ...MANAGER_ATTENDANCE_QR_SEED_CODES,
      ...MANAGER_PART2_SEED_CODES,
      ...MANAGER_PART3_SEED_CODES,
      ...MANAGER_BOOKING_SEED_CODES,
      ...MANAGER_PART4_SEED_CODES,
      ...MANAGER_PART6_SEED_CODES,
      ...MANAGER_PRICE_SEED_CODES,
      ...MANAGER_PART7_SEED_CODES,
      ...MANAGER_PART6_STOCK_SEED_CODES,
      ...MANAGER_PART7_CASHOUT_SEED_CODES,
      ...MANAGER_PART7_PNL_SEED_CODES,
      ...MANAGER_PART6_COUNT_SEED_CODES,
      ...MANAGER_PART6_PURCHASE_SEED_CODES,
      ...MANAGER_REPORT_SEED_CODES,
      ...MANAGER_PART6_TRANSFER_SEED_CODES,
      ...MANAGER_SCHEDULE_SEED_CODES,
      ...MANAGER_WEBSITE_SEED_CODES,
      ...MANAGER_CLOSING_SEED_CODES,
      ...MANAGER_ELIGIBILITY_SEED_CODES,
      ...MANAGER_LEAVE_SEED_CODES,
      ...MANAGER_ATTENDANCE_SEED_CODES,
      ...MANAGER_AUDIT_SEED_CODES,
    ],
  },
  {
    name_en: 'Barber',
    name_mm: 'ဘာဘာ',
    codes: [
      ...BARBER_PART3_SEED_CODES,
      ...BARBER_BOOKING_SEED_CODES,
      ...BARBER_SEED_CODES,
      ...BARBER_PART6_STOCK_SEED_CODES,
    ],
  },
] as const;

@Injectable()
export class SeedRoles {
  constructor(
    private readonly repository: CompanyRepository,
    private readonly audit: Audit,
    private readonly clock: Clock,
  ) {}

  /** Creates the three roles when the company has none; otherwise changes nothing. */
  async ensure(tx: Tx, companyId: string): Promise<void> {
    if ((await this.repository.roleCount(tx, companyId)) > 0) return;
    const now = this.clock.now();
    const permissions = await this.repository.activePermissions(tx);
    const id = () => uuidV7(now.getTime());
    for (const seed of SEED_ROLES) {
      const codes = seed.codes === 'all' ? [...permissions.keys()] : [...seed.codes];
      const role = {
        id: id(),
        company_id: companyId,
        name_mm: seed.name_mm,
        name_en: seed.name_en,
      };
      const permissionIds = codes.map((code) => {
        const permissionId = permissions.get(code);
        if (permissionId === undefined)
          throw new Error(`seed role ${seed.name_en}: no code ${code}`);
        return permissionId;
      });
      await this.repository.createRole(tx, role, permissionIds, id, now);
      this.audit.emitSystem({
        action: 'role.create',
        entity_type: 'roles',
        entity_id: role.id,
        after: { name_mm: role.name_mm, name_en: role.name_en, codes: [...codes].sort() },
      });
    }
  }
}
