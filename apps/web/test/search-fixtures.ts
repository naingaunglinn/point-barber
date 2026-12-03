import {
  BookingStatus,
  type BookingSearchHit,
  type CustomerSearchHit,
  CustomerStatus,
  type GlobalSearchResult,
  type SaleSearchHit,
  type SearchHit,
} from '@point/shared';

// add-global-search — the answers of `GET /v1/search` the component tests use (spec-fixtures §2 · §3): Ma Su
// with her 12/Oct B3 booking and the sale B3-2026-SEP-00006, and the employees named Ko.
export const SEARCH_IDS = {
  customer: '0199a3f2-0000-7000-8010-000000000001',
  booking: '0199a3f2-0000-7000-8011-000000000001',
  sale: '0199a3f2-0000-7000-8012-000000000006',
  aung: '0199a3f2-0000-7000-8003-00000000e004',
  min: '0199a3f2-0000-7000-8003-00000000e005',
  branch: '0199a3f2-0000-7000-8001-0000000000b3',
} as const;

export const EMPTY_SEARCH: GlobalSearchResult = {
  customers: [],
  bookings: [],
  sales: [],
  employees: [],
};

export const MA_SU_CUSTOMER: CustomerSearchHit = {
  id: SEARCH_IDS.customer,
  name: 'Ma Su',
  phone: '09 7712 3456',
  status: CustomerStatus.ACTIVE,
};

export const MA_SU_BOOKING: BookingSearchHit = {
  id: SEARCH_IDS.booking,
  starts_at: '2026-10-12T14:00:00+06:30',
  branch_id: SEARCH_IDS.branch,
  customer_name: 'Ma Su',
  booked_employee_id: SEARCH_IDS.aung,
  status: BookingStatus.BOOKED,
};

export const SALE_00006: SaleSearchHit = {
  id: SEARCH_IDS.sale,
  receipt_number: 'B3-2026-SEP-00006',
  finished_at: '2026-09-28T10:42:00+06:30',
  branch_id: SEARCH_IDS.branch,
  total_amount: 15000,
};

export const KO_AUNG_HIT: SearchHit = {
  id: SEARCH_IDS.aung,
  type: 'employee',
  title: 'Ko Aung',
  subtitle: 'E004',
  branch_id: null,
  link_path: `/employees/${SEARCH_IDS.aung}`,
};

export const KO_MIN_HIT: SearchHit = {
  id: SEARCH_IDS.min,
  type: 'employee',
  title: 'Ko Min',
  subtitle: 'E005',
  branch_id: null,
  link_path: `/employees/${SEARCH_IDS.min}`,
};

/** Ma Su's answer for `su`: Customers and Bookings, no Sales, no Employees (a Manager without employee codes). */
export const SU_RESULT: GlobalSearchResult = {
  ...EMPTY_SEARCH,
  customers: [MA_SU_CUSTOMER],
  bookings: [MA_SU_BOOKING],
};
