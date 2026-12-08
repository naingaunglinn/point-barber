import {
  type CustomerLookupDto,
  CustomerStatus,
  type EmployeePickDto,
  type Grant,
  type MeResponse,
  ScopeType,
  customerLookupSchema,
  employeePickSchema,
} from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { IDS, meOf } from './pos-fixtures';

// add-staff-booking — the people and answers of the booking drawer's tests (spec-fixtures §2 / §10.5, Monday
// 05/Oct/2026): Ma Hnin is the seed Manager of B3 (the four booking codes at B3 — owner #9) and Ko Aung a
// Barber of B3 with no booking code, so he books only himself. Each answer is parsed with the strict response
// schema, so a test never feeds the drawer a shape the API cannot answer.

const ids = FIXTURE_IDS;
export const BOOKING_IDS = {
  AUNG: ids.employees.E004,
  HNIN: ids.employees.E002,
  MIN: ids.employees.E005,
  MA_SU: ids.customers.MA_SU,
  BK_SU: '0199a3f2-0000-7000-8010-000000000001',
} as const;
const atB3 = (code: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [IDS.B3],
});
const CODES = ['booking.view', 'booking.create', 'booking.update', 'booking.delete'] as const;

export const BOOKING_PEOPLE: Readonly<Record<'hnin' | 'aung', MeResponse>> = {
  hnin: meOf({
    user: { ...meOf().user, id: ids.users.E002, email: 'hnin@point.test' },
    employee: {
      ...meOf().employee,
      id: BOOKING_IDS.HNIN,
      employee_code: 'E002',
      name_mm: 'မနှင်း',
      name_en: 'Ma Hnin',
    },
    grants: CODES.map(atB3),
  }),
  aung: meOf({ grants: [atB3('booking.view')] }),
};

export function pickOf(id: string, name: string): EmployeePickDto {
  return employeePickSchema.parse({
    id,
    employee_code: 'E000',
    name_mm: name,
    name_en: name,
    photo_url: null,
    display_name: name,
    branch_ids: [IDS.B3],
  });
}
export const BARBERS = [pickOf(BOOKING_IDS.AUNG, 'Ko Aung'), pickOf(BOOKING_IDS.MIN, 'Ko Min')];

/** Ma Su (09 7712 3456) with her BK-SU booking of 05/Oct/2026 2:00 PM ahead. */
export function maSuLookup(upcoming = true): CustomerLookupDto {
  return customerLookupSchema.parse({
    id: BOOKING_IDS.MA_SU,
    name: 'Ma Su',
    phone: '+95977123456',
    status: CustomerStatus.ACTIVE,
    notes: null,
    last_visit_at: '2026-10-01T15:00:00+06:30',
    upcoming_bookings: upcoming
      ? [{ id: BOOKING_IDS.BK_SU, starts_at: '2026-10-05T14:00:00+06:30', branch_id: IDS.B3 }]
      : [],
  });
}
