import { expect } from 'vitest';

// Fetch mocks that answer by route (`routeFetch`, `stockFetch`) throw on a URL no route names, and record it here. The
// page may catch that rejection like a network error, so the test fails in `afterEach` (test/setup.ts) whatever the
// page did with it. Before, an unrouted URL answered 404 (or a catch-all answered everything) and a screen that crashed
// on an answer it never got passed unseen (#368: the bell).
//
// The test files below were written when an unrouted URL answered 404, and many of them lean on it. They keep that
// answer until each one names its requests: a file leaves the list in the PR that routes its calls, and a new test
// file is strict from its first line. Never add a file to the list (the two `BookingDrawer.*` files were split off
// `BookingDrawer.test.tsx` and keep its reliance).
const LENIENT_FILES: ReadonlySet<string> = new Set([
  'app/staff/(authed)/calendar/calendar-screen.test.tsx',
  'app/staff/(authed)/clock/poster-clock-screen.test.tsx',
  'app/staff/(authed)/customers/customers-screen.test.tsx',
  'app/staff/(authed)/employees/[id]/employee-schedule-tab.test.tsx',
  'app/staff/(authed)/employees/[id]/employee-screen.test.tsx',
  'app/staff/(authed)/employees/employees-screen.test.tsx',
  'app/staff/(authed)/finance/commission-plans/[id]/plan-screen.test.tsx',
  'app/staff/(authed)/finance/commission-plans/commission-plans-screen.test.tsx',
  'app/staff/(authed)/me/attendance/my-attendance-screen.test.tsx',
  'app/staff/(authed)/me/devices/devices-screen.test.tsx',
  'app/staff/(authed)/me/leave/my-leave-screen.test.tsx',
  'app/staff/(authed)/me/schedule/my-schedule-screen.test.tsx',
  'app/staff/(authed)/profile/profile-screen.test.tsx',
  'app/staff/(authed)/receipts/receipt-page.test.tsx',
  'app/staff/(authed)/roles/roles-screen.test.tsx',
  'app/staff/(authed)/sales/[id]/late-entry-steps.test.tsx',
  'app/staff/(authed)/sales/[id]/product-lines.test.tsx',
  'app/staff/(authed)/sales/[id]/product-sale.test.tsx',
  'app/staff/(authed)/sales/[id]/sale-screen.test.tsx',
  'app/staff/(authed)/settings/additional/additional-settings-screen.test.tsx',
  'app/staff/(authed)/settings/additional/settings-drawers.test.tsx',
  'app/staff/(authed)/settings/branches/branches-screen.test.tsx',
  'app/staff/(authed)/settings/company/company-screen.test.tsx',
  'app/staff/(authed)/settings/eligibility/eligibility-screen.test.tsx',
  'app/staff/(authed)/settings/leave-types/leave-types-screen.test.tsx',
  'app/staff/(authed)/settings/prices/[serviceId]/price-page-screen.test.tsx',
  'app/staff/(authed)/settings/prices/prices-screen.test.tsx',
  'app/staff/(authed)/settings/services/services-screen.test.tsx',
  'app/staff/(authed)/stock/counts/[id]/count-screen.test.tsx',
  'app/staff/(authed)/stock/counts/counts-screen.test.tsx',
  'app/staff/(authed)/stock/levels/levels-screen.test.tsx',
  'app/staff/(authed)/stock/movements/movements-screen.test.tsx',
  'app/staff/(authed)/stock/products/[id]/product-screen.test.tsx',
  'app/staff/(authed)/stock/products/products-screen.test.tsx',
  'app/staff/(authed)/stock/purchases/purchases-screen.test.tsx',
  'app/staff/(authed)/stock/suppliers/suppliers-screen.test.tsx',
  'app/staff/(authed)/stock/transfers/[id]/transfer-screen.test.tsx',
  'app/staff/(authed)/stock/transfers/transfers-screen.test.tsx',
  'app/staff/(authed)/stock/usage/usage-screen.test.tsx',
  'app/staff/(authed)/team/attendance/qr/branch-qr-screen.test.tsx',
  'app/staff/(authed)/team/leave/team-leave-screen.test.tsx',
  'app/staff/(authed)/team/schedule/pattern/pattern-screen.test.tsx',
  'app/staff/(authed)/team/schedule/roster-screen.test.tsx',
  'app/staff/(authed)/today/today-screen.test.tsx',
  'app/staff/(authed)/visits/new/new-visit-screen.test.tsx',
  'app/staff/(authed)/website/company/company-screen.test.tsx',
  'components/attendance/ClockChip.test.tsx',
  'components/attendance/ClockInFlow.test.tsx',
  'components/attendance/attendance-nav.test.tsx',
  'components/booking/BookingDetail.test.tsx',
  'components/booking/BookingDrawer.options.test.tsx',
  'components/booking/BookingDrawer.save.test.tsx',
  'components/booking/BookingDrawer.test.tsx',
  'components/booking/BookingDrawerHost.test.tsx',
  'components/commission/money-nav.test.tsx',
  'components/counts/CountReviewStep.test.tsx',
  'components/customers/customers-nav.test.tsx',
  'components/employees/UserMenu.test.tsx',
  'components/employees/employees-nav.test.tsx',
  'components/leave/LeaveDrawer.test.tsx',
  'components/leave/LeaveRequestForm.test.tsx',
  'components/leave/leave-inbox.test.tsx',
  'components/leave/leave-nav.test.tsx',
  'components/pos/inbox-nav.test.tsx',
  'components/prices/PricesPanel.test.tsx',
  'components/products/catalogue-nav.test.tsx',
  'components/purchases/purchase-form.test.tsx',
  'components/receipts/receipts-nav.test.tsx',
  'components/reports/ReportScreen.operations.test.tsx',
  'components/reports/ReportScreen.payments.test.tsx',
  'components/reports/ReportScreen.test.tsx',
  'components/reports/reports-nav.test.tsx',
  'components/roles/roles-nav.test.tsx',
  'components/schedule/EmployeeScheduleTab.test.tsx',
  'components/schedule/schedule-nav.test.tsx',
  'components/settings/branches-nav.test.tsx',
  'components/settings/cancel-reasons-nav.test.tsx',
  'components/settings/eligibility-nav.test.tsx',
  'components/settings/leave-types-nav.test.tsx',
  'components/settings/prices-nav.test.tsx',
  'components/settings/services-nav.test.tsx',
  'components/settings/settings-nav.test.tsx',
  'components/settings/settings-store-nav.test.tsx',
  'components/transfers/ReceiveForm.test.tsx',
  'components/transfers/TodayTransfers.test.tsx',
  'components/transfers/TransferDraftForm.test.tsx',
  'components/website/website-nav.test.tsx',
  'lib/attendance/queries.test.tsx',
  'lib/session/maintenance.test.tsx',
]);

const unrouted: string[] = [];

/** The path of the running test file, from `apps/web`. */
function currentFile(): string {
  const path = expect.getState().testPath ?? '';
  return path.split('/apps/web/')[1] ?? path;
}

/** Whether the running test file still gets the old 404 for an unrouted URL. */
export function isLenient(): boolean {
  return LENIENT_FILES.has(currentFile());
}

/** The error of an unrouted request; the request is remembered for the end of the test. */
export function unroutedError(method: string, url: string): Error {
  unrouted.push(`${method} ${url}`);
  return new Error(`Unrouted fetch: ${method} ${url} - add it to the test's routes`);
}

/** The unrouted requests since the last call, forgotten. */
export function takeUnrouted(): string[] {
  return unrouted.splice(0);
}
