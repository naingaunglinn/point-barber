# Module map

The API is one NestJS application split into 13 modules: the bounded contexts of ADR-001, fixed by
design D1 of `add-repo-scaffold`. Each module is a folder under `apps/api/src/modules/`.

A module folder is created by the change that first needs it. After `add-repo-scaffold` only
`platform` existed; `add-foundation-auth-access` adds `auth` (sign-in, sessions, `/me`) and `people`
(company, branches, employees, roles, the permission catalogue). Sign-in and access are described in
[`auth-and-access.md`](auth-and-access.md). **No module outside this table is ever added**; a new resource goes into the module
that owns its part.

| Module         | Owns (API part → resources)                                                                                                                                                                                                                                                              |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`         | Part 1: login, sessions, devices, one-time codes, the Google hand-off of the shell and the PWA (P1.AUTH.06 — `HandoffStore` in memory, no table; add-android-shell)                                                                                                                      |
| `people`       | Part 1: company, branches, employees, branch assignments, roles, permissions                                                                                                                                                                                                             |
| `catalog`      | Part 2: service categories, services, options, prices, eligibility                                                                                                                                                                                                                       |
| `scheduling`   | Part 2: patterns, shifts, availability, leave · Part 5: attendance                                                                                                                                                                                                                       |
| `booking`      | Part 3: customers, bookings, cancel reasons, public booking                                                                                                                                                                                                                              |
| `delivery`     | Part 4: visits and visit lines                                                                                                                                                                                                                                                           |
| `sales`        | Part 4: sales, sale items, receipt counters, payment methods, payments, discounts, refunds, adjustments                                                                                                                                                                                  |
| `cash-closing` | Part 7: daily closing, cash outs and returns (`DayLock`)                                                                                                                                                                                                                                 |
| `commission`   | Part 5: commission plans and the estimate                                                                                                                                                                                                                                                |
| `payroll`      | Part 5: salaries, payroll runs, payslips, receivables (`PayrollLock`)                                                                                                                                                                                                                    |
| `finance`      | Part 7: expenses, manual incomes, P&L                                                                                                                                                                                                                                                    |
| `inventory`    | Part 6                                                                                                                                                                                                                                                                                   |
| `platform`     | Part 1: settings and system (health, status) · Part 8: notifications, attachments and storage, audit, import / export, backup, website content, reports · jobs, documents, mail · `realtime` (the Socket.IO gateway, the bridge, the two ports `SocketSessions` and `RealtimeDirectory`) |

The API parts are in point-sdd [`docs/api/`](../../../point-sdd/docs/api/).

## Table ownership

A module writes only its own tables (rule 1 below). A module reads another module's table only
through that module's `index.ts`, or in its own repository when the owning change says so. Each change
adds rows for the tables it first writes. The list starts with `add-walkin-visit-checkout`; the rows of
`auth` and `people` were added by `add-ci-guards`, whose guard `check-table-ownership` reads this list
and fails a repository that writes a table its module does not own.

| Module         | Writes                                                                                                                                                                                                                                                                       | Added by                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `delivery`     | `visits`                                                                                                                                                                                                                                                                     | `add-walkin-visit-checkout`  |
| `sales`        | `sales`, `sale_items`, `receipt_counters`, `payment_methods`, `payments`, `refunds`, `refund_items`, `sale_adjustments`                                                                                                                                                      | `add-walkin-visit-checkout`  |
| `sales`        | `discount_codes`, `discount_code_branches`, `discount_code_customer_uses`                                                                                                                                                                                                    | `add-discount-codes`         |
| `sales`        | `discount_requests`                                                                                                                                                                                                                                                          | `add-discount-requests`      |
| `booking`      | `customers`                                                                                                                                                                                                                                                                  | `add-walkin-visit-checkout`  |
| `booking`      | nothing new — reads `bookings`, `booking_items`, `booking_cancel_reasons` (customer statistics, timeline, archive guard)                                                                                                                                                     | `add-customer-management`    |
| `booking`      | `bookings`, `booking_items` — the booking rows and their items: create, details edit (P3.BKG.04 / 06), reschedule (P3.BKG.08 — it also deletes the removed items, owner A2) and the internal event `booking.slot_released` (no consumer)                                     | `add-staff-booking`          |
| `booking`      | nothing new — `BookingList.page` reads `bookings`, `booking_items`, `services`, `customers`; no lock (P3.BKG.01)                                                                                                                                                             | `add-booking-list`           |
| `platform`     | `attachments` (generated rows only — receipts)                                                                                                                                                                                                                               | `add-walkin-visit-checkout`  |
| `platform`     | `attachments` — the staging rows of an upload (`POST /v1/attachments`); the generated rows are above                                                                                                                                                                         | `add-attachments-upload`     |
| `platform`     | `settings` (insert / update, never delete) · `settings_history` (written only by the trigger `settings_history_trg`)                                                                                                                                                         | `add-settings-store`         |
| `catalog`      | `service_categories`, `services`, `branch_services`, `service_prices` (close only)                                                                                                                                                                                           | `add-service-catalogue`      |
| `catalog`      | `service_option_groups`, `service_option_values`, `service_variants`, `service_variant_values` · closes `service_prices`                                                                                                                                                     | `add-option-services`        |
| `catalog`      | `service_prices` (the grid writes: insert, shorten `effective_to`, archive — never delete) · reads `branch_services`, `service_variants`, `employee_service_eligibilities`                                                                                                   | `add-service-prices`         |
| `cash-closing` | nothing yet — reads `daily_closings`                                                                                                                                                                                                                                         | `add-walkin-visit-checkout`  |
| `payroll`      | nothing yet — reads `payroll_runs`                                                                                                                                                                                                                                           | `add-walkin-visit-checkout`  |
| `people`       | `companies` (the profile — P1.CO.02)                                                                                                                                                                                                                                         | `add-company-profile`        |
| `scheduling`   | `schedule_patterns`, `schedule_shifts` — the pattern save and the job `shifts.generate` (queue in `db/scripts/migrate.mjs`)                                                                                                                                                  | `add-schedule-patterns`      |
| `scheduling`   | `leave_types` — P2.LVT.02 – 04 (reads `leaves` for the archive's PENDING check)                                                                                                                                                                                              | `add-leave-types`            |
| `scheduling`   | `schedule_shifts` — the single-day writes P2.SHF.03 / 04 / 05 / 08 (reads `leaves`, `bookings` through its port)                                                                                                                                                             | `add-schedule-roster`        |
| `scheduling`   | `branch_attendance_qr_tokens`, `attendance_records`, `attendance_exceptions` — the branch QR (P5.QR.01 – 03), the own clock-in / clock-out and the clock-time exceptions; the folder `scheduling/attendance/`                                                                | `add-attendance-clock`       |
| `scheduling`   | `attendance_records` (manual entry, close, correction, void) and `attendance_exceptions` (statuses) — P5.ATR.03 – 06 and P5.EXC.02, the job `attendance.detect_exceptions` (queue in `db/scripts/migrate.mjs`); the folder `scheduling/attendance/`                          | `add-attendance-records`     |
| `scheduling`   | `leaves` — P2.LV.03 / 05 – 08 (the leave requests; reads `bookings` through `BookedBlocksPort`); the folder `scheduling/leave/`                                                                                                                                              | `add-leave-requests`         |
| `booking`      | `booking_cancel_reasons` — the P3.CRS writes and the base-seed step `cancel reasons` (order 40, after payment methods 30)                                                                                                                                                    | `add-booking-cancel-reasons` |
| `platform`     | `notifications`, `notification_types` — the emit, the bell's reads and the catalogue sync (P8.NTF.01 / 02; the writes and the types screens follow)                                                                                                                          | `add-notifications-inbox`    |
| `platform`     | `branch_opening_hours`, `branch_closures` — the website's hours and closures (P8.WEB.04 / 06 – 08)                                                                                                                                                                           | `add-website-management`     |
| `payroll`      | `employee_receivables`, `employee_receivable_repayments` — the cash rows here (`source` "cash"), the payroll rows from row 54                                                                                                                                                | `add-receivables`            |
| `payroll`      | `payroll_runs`, `payroll_entries`, `payroll_lines`, `payroll_attendance_items`, `commission_results`, `commission_result_lines` — runs, Calculate, review, cancel                                                                                                            | `add-payroll-runs`           |
| `commission`   | `commission_plans`, `commission_plan_tiers`, `employee_commission_plans` — P5.COM / P5.CPA (the three writes), the base-seed plan "Point ပုံမှန်"                                                                                                                            | `add-commission-plans`       |
| `payroll`      | nothing new — reads `commission_results`, `payroll_runs` (the `AssignmentUsage` and `PayrollLockPort` implementations)                                                                                                                                                       | `add-commission-plans`       |
| `sales`        | nothing new — reads `sales`, `sale_items`, `refund_items`, `sale_adjustments` (the `CommissionableSales` implementation, one grouped read)                                                                                                                                   | `add-commission-plans`       |
| `commission`   | nothing — reads the plans and assignments, calls the ports `CommissionableSales` and `PublishedCommission` (`Commission.estimate`, `Earnings`, `OwnEarningsGate`)                                                                                                            | `add-commission-estimate`    |
| `payroll`      | nothing new — reads `payroll_runs`, `payroll_entries`, `commission_results` (the `PublishedCommission` implementation, registered in `PayrollModule.onModuleInit`)                                                                                                           | `add-commission-estimate`    |
| `inventory`    | `product_categories`, `products`, `suppliers`, `stock_adjustment_reasons` · reads `branch_stock_levels`, `stock_transfers`, `stock_transfer_items`, `purchases`, `purchase_items`, `stock_counts`, `stock_count_items`                                                       | `add-product-catalogue`      |
| `inventory`    | `branch_stock_levels`, `stock_movements` — the level cache and the append-only ledger, written only by `StockLedger.post` (D-STK-06)                                                                                                                                         | `add-stock-levels-usage`     |
| `inventory`    | `purchases`, `purchase_items` — the purchase document and its lines (drafts, send to admin, post; P6.PUR.01 – 08); imports `finance` (`Expenses.createAuto`, the port `PurchaseLabels`)                                                                                      | `add-purchases`              |
| `inventory`    | `stock_transfers`, `stock_transfer_items` — the transfer document and its lines (drafts, send, receive; P6.TRF.01 – 09)                                                                                                                                                      | `add-stock-transfers`        |
| `inventory`    | `stock_counts`, `stock_count_items` — the count document and its lines (start, blind entry, review, post, cancel; P6.CNT.01 – 08)                                                                                                                                            | `add-stock-counts`           |
| `auth`         | `login_otps`, `user_sessions`, `users` (the INVITED row is created by `createInvited`, which `people` calls through its registry)                                                                                                                                            | `add-foundation-auth-access` |
| `people`       | `branches`                                                                                                                                                                                                                                                                   | `add-branch-management`      |
| `people`       | `employees`, `employee_roles`, `permissions`, `role_permissions`, `roles`                                                                                                                                                                                                    | `add-foundation-auth-access` |
| `people`       | `employee_branches`, `employee_role_branches` — the first branch and role assignments of a create (P1.EMP.02)                                                                                                                                                                | `add-employee-management`    |
| `finance`      | `expense_categories`, `income_categories` — the P7.CAT writes and the base-seed step `system expense categories` (order 50); exports the port `ExpenseCategoryUsage` and `StarterCategories`                                                                                 | `add-finance-master-lists`   |
| `cash-closing` | `cash_out_reasons` — the P7.COR writes and the base-seed step `cash-out reasons` (order 60); reads `cash_outs` (used count); implements `ExpenseCategoryUsage`                                                                                                               | `add-finance-master-lists`   |
| `cash-closing` | `cash_outs`, `cash_returns` — the nine routes P7.CSO.01 – 06 and P7.CRT.01 – 03 and the job `closing.month_end_must_return` (queue in `db/scripts/migrate.mjs`) · ports `ReceivableLedger` and the gate `DailyClosings.openDays`                                             | `add-cash-outs-returns`      |
| `finance`      | `expenses`, `manual_incomes` (add-expenses-incomes) · reads the expense and income categories, `payment_methods` (through the port `PaymentMethodLookup`) and `attachments` (through `Attachments`)                                                                          | `add-expenses-incomes`       |
| `catalog`      | `employee_service_eligibilities` — the P2.ELG.02 bulk set (insert, close, archive; first writer outside the seeds; `catalog` owns the table — add-service-eligibility design D1 · ADR-001 rule 1)                                                                            | `add-service-eligibility`    |
| `platform`     | nothing — the report shell (`platform/reports`) reads `branches` for the company scope of a report and writes no table; reports are read-only (ADR-015)                                                                                                                      | `add-reports-sales`          |
| `sales`        | nothing new — the report definitions of ① – ④ (`sales/reports`) read `sales`, `sale_items`, `payments`, `refunds`, `refund_items`, `sale_adjustments`, `discount_codes`, `discount_requests`                                                                                 | `add-reports-sales`          |
| `scheduling`   | nothing — `Availability` (P2.AVL.01 – 03) reads `schedule_shifts`, `leaves`, and the other tables through ports and reads; no write, no advisory lock                                                                                                                        | `add-availability-lookup`    |
| `payroll`      | `employee_salaries` (insert, update, archive — never delete), `payroll_line_categories` (insert, update, archive) (the setting `payroll.manual_allocation` stays in `platform`'s `settings`, written through `SettingsWrites`)                                               | `add-salaries-pay-tab`       |
| `platform`     | `backup_runs` — the run rows of the backups (the sidecar's reports, the restore authorisation and cancel; P8.BAK / P8.INT); `settings` for `system.maintenance` only through `SettingsWrites`; the owner-role step `backup role` in `db/scripts/migrate.mjs` writes no table | `add-backup-restore`         |
| `platform`     | `exports` — one row per accepted background export; inserted with the audit row and the job, deleted by `exports.purge`                                                                                                                                                      | `add-data-export`            |
| `booking`      | `bookings` — only `status` and `updated_at` for Part 4, through `BookingLifecycle` (P3-RULE-09); the Part 3 writes come with their changes                                                                                                                                   | `add-booking-visit-start`    |
| `booking`      | nothing — the calendar feed (P3.BKG.02, `booking/calendar`) reads `bookings`, `booking_items`, `services`; the roster through `scheduling/index.ts` (`Roster.employeesWorking`)                                                                                              | `add-booking-calendar`       |
| `booking`      | nothing new — owns the pg-boss queues `booking.noshow_alarm` and `booking.noshow_autocancel` (`NoshowTimer`, no `singletonKey`); reads `audit_events` for the snooze count (`booking.noshow_snooze` rows — P3.BKG.10)                                                        | `add-booking-noshow`         |

The report layer of `add-reports-sales` (design D1 · ADR-015 action item 1 · ADR-001 rule 1): the shell — registry,
period, scope, runner, comparison, tables, catalogue and the one controller of P8.RPT.01 – .07 — is `platform/reports`
and imports no business module. Each report is a definition registered at module start by the module that owns its
data: `sales/reports` (① – ④), `cash-closing/reports` (⑤) and `finance/reports` (⑥). The report queries are read-only
and run in one `REPEATABLE READ READ ONLY` snapshot (`TransactionRunner.snapshot`); ② and ④ join `visits` (`delivery`)
and `customers` (`booking`) inside `sales` repositories, ① also reads `services`, `products`, the two category tables,
`visits`, `employees` and `branches` for names, line kinds and flags, and the shell reads `branches` (`people`) for the company
scope. These are the standing read-only cross-module exception of CG-ARCH-02 ("the report queries of ADR-015"); no
report writes a table, so the ownership list gains no write.

`add-reports-operations` (design D1 · task 1.1) adds the four report definitions of ⑦ – ⑩ to that layer, each registered
at module start by the module that owns its data: `payroll/reports` (⑦), `scheduling/attendance/reports` (⑧),
`booking/reports` (⑨) and `inventory/reports` (⑩). They write no table, so the ownership list gains no row. ⑨'s
read-only join of `audit_events` (`platform`) inside a `booking` repository is the same standing read-only exception of
CG-ARCH-02 (the report queries of ADR-015). Its customer members (served, returning, unidentified visits) count
FINISHED visits, which `sales` owns, so they come through a port: `booking` declares `VisitCustomersPort`
(`VisitCustomersRegistry`) and `sales` implements and registers it at start-up, as for `CustomerActivity` — `booking`
never imports `sales`. ⑦'s `PrivateScope`
(`platform/reports`) resolves the company-scope-only read of a private code (P5-RULE-01); the exports of the four
reports are `<module>/reports/<key>.export.ts` (part F).

The dashboards of `add-dashboards` (design D1 · ADR-001 rule 1 · ADR-015): `platform/dashboards` owns P8.DSH.01 – 04
(`GET /v1/dashboard/overview`, `/attention`, `/me` and `GET /v1/approvals/counts`) and writes no table, no audit row and
no event. It reads no other module's tables: a `DashboardRegistry` (exported from `platform/index.ts`) is filled at module
start by each supplier module with its tiles, cards, approval types and _My day_ sections, each calling that module's own
service through `providers/<change>.ts`. A tile is computed by the report function behind its code (reading 2), so it
equals the report. `commission` registers the _My day_ earnings section itself (add-dashboards D5), as `people` fills the
platform ports — `platform` never imports `commission`. All four answers run in one `REPEATABLE READ READ ONLY` snapshot.

The availability function of `add-availability-lookup` (design D1 · ADR-001 rule 1) is `scheduling/availability`. It
reads `catalog`, `people` and `platform` through their public surfaces and reaches `booking` and `delivery`
through two ports it declares: `BookedBlocksPort` (implemented by `booking`'s `BookedBlocks`; `busyBlocks` is added
next to `add-schedule-patterns`' `forEmployeeDates`) and `VisitBusyPort` (implemented by `delivery`'s `VisitBusy`),
both registered at start-up, so `scheduling` never imports `booking` or `delivery`. The read-only additions are
`PriceQuote.checkItems` / `quoteEach` and `Eligibility.eligibleByDate` (`catalog`), `Assignments.activeAssignedByDate`
and `PeopleDirectory.pickerOrder` (`people`), `BookingItems.plannedMinutes` (`booking`) and `Sales.activeServiceLines`
(`sales`). No table is written and no advisory lock is taken, so the ownership list gains no write and the lock
table no row.

Global search of `add-global-search` (design D1 · ADR-001 rule 1): `platform/search` owns `GET /v1/search` and
imports no other module's tables. It reads the caller's grants and calls the ports it declares in `SearchPorts`:
`CustomerSearchPort` and `BookingSearchPort` (registered by `booking`'s `BookingModule.onModuleInit`) and
`SaleSearchPort` (registered by `sales`) and `EmployeeSearchPort` (registered by `people`'s `PeopleModule.onModuleInit`; it
asks `EmployeeListRepository`, the list query of `add-employee-management`). The search is a read — it writes no table and takes no advisory lock, so the
ownership list gains no write.

Two ports carry the Part 4 history to `booking` without an import of `sales` (walk-in design D1):
`CustomerActivity`, declared by `booking` and implemented by `sales`, answers the visit and sale
figures of a customer; `VisitsPort`, declared by `sales` and implemented by `delivery`, answers the
visit fields. `add-customer-management` extends both (its design D1): `CustomerActivity` gains the visit
aggregate, the totals, the recent visits and the timeline entries; `VisitsPort` gains `readMany`.
`add-booking-visit-start` (design D1) makes `delivery` import `booking` (`Bookings`, `BookingLifecycle`,
`BookingItemsForVisit`) and adds the port `BookingVisitLookup`, declared by `booking` and implemented by
`delivery` (the visit id of a booking); `booking` imports neither `delivery` nor `sales`.

The receivables of `add-receivables` (design D1, D6) cross three module lines. `ReceivableLedger` is the
port declared by `cash-closing` and implemented by `payroll` (`PayrollReceivableLedger`, registered in
`PayrollModule.onModuleInit`): the type 2 cash out issues, re-words and cancels its receivable through
it in its own transaction, and `cash-closing` never imports `payroll`. `people` gives `payroll` two
one-row reads through `PeopleDirectory`: `employeeStatus` and `userIdOfEmployee`. `payroll/index.ts`
exports `ReceivableReads`, `receivableBalance`, `amountDue` and `ReversalCarry` for the payroll run and
Mark paid, so none of them re-derives a balance.

The payroll run of `add-payroll-runs` (design D1) reads sales, attendance, shifts, leaves and daily closings
through ports `payroll` declares (`SalesInputs`, `AttendanceInputs`, `ScheduleInputs`, `LeaveInputs`,
`ClosingGate`) and the owning modules register in `PayrollInputRegistry` at start-up; `payroll` imports none
of `sales`, `scheduling` or `cash-closing`. `ClosingGate` is optional until `add-daily-closing`.
`add-salaries-pay-tab` (design D1): `payroll` writes `employee_salaries` and `payroll_line_categories`
and imports `people` and `platform` only through their `index.ts`. `people` gives `payroll` two more
reads through `PeopleDirectory`: `employeesForPay` (the employees of the salary overview, bounded by the
read ceiling, with the primary branch as of a date) and `exists`. `payroll` writes the setting
`payroll.manual_allocation` only through `SettingsWrites.write` (exported by `platform/index.ts`), under
the advisory key `allocshares:<company_id>`.

The commission plans of `add-commission-plans` (design D1) cross two module lines without an import of
`sales` or `payroll` by `commission`. It declares three ports, kept in `CommissionRegistry`:
`CommissionableSales` (implemented by `sales`, registered in `SalesModule.onModuleInit`),
`AssignmentUsage` and `PayrollLockPort` (implemented by `payroll`, registered in
`PayrollModule.onModuleInit`). `payroll` and `sales` import `commission` to register; `commission`
imports neither.

`add-stock-levels-usage` (design D1, SL4) adds the port `SalesStockPort` — `openProductSales` (the open sales
that hold a product) and `referenceLabels` (the receipt and RF numbers of a movement's reference). It is
declared by `inventory` and implemented by `sales` (`SalesStockAdapter`, registered in
`SalesModule.onModuleInit` through `SalesStockRegistry`), because later `sales` code calls
`StockLedger.post` and so imports `inventory`: `inventory` never imports `sales` (`import-x/no-cycle`).

`add-service-prices` (design D1, D8) adds the port `EligibilityFilter` — `keep(db, { branch_id, service_ids, home,
date, employee_ids })`, the employees among `employee_ids` that are eligible for every listed service. It is declared
by `people` (the employee picker P1.EMP.09, `GET /v1/employees/pickable`) and implemented by `catalog`
(`EligibleEmployees`, registered in `CatalogModule.onModuleInit` through `EligibilityFilter.use`), because the
eligibility rows are `catalog`'s and `people` never imports `catalog`. The grid writes of `service_prices` (the
write, the copy and the withdraw) are `catalog`'s (the table row above).

The website refresh (API-PUB-03 · ADR-006) has one owner: `platform/website` — `SiteContent.touch(tx,
tags)`, which every writer of website data calls inside its write transaction; it raises
`site.content_changed` and queues `site.revalidate` (no table of its own). Added by
`add-company-profile`, whose company edit is its first caller.

The website management of `add-website-management` (design D1) lives in `platform/website` too and
reads four other modules through public reads they add to their `index.ts`. Those modules build on
`platform`, so each registers its read into a `platform/website` port at start-up, as `people` does
for the settings store (each port and read comes with the part that first uses it, A2 – A5): `booking` — `BookingReads.bookedInRange` (BOOKED bookings inside a closure);
`catalog` — `ServiceCatalog.countOnWebsite`; `people` — `PublicPeople.activeProfiles` and
`PeopleDirectory.branchesForWebsite`; `scheduling` — `TodayShifts.branchesOf` (shared with
`add-schedule-patterns`; the first change to merge creates it).
Part A5 adds the ports `WebsiteDirectory` (`people`: the company, `PeopleDirectory.branchesForWebsite`,
`PublicPeople.activeProfiles`), `WebsiteCatalog` (`catalog`) and `WebsiteShifts` (`scheduling`).

The public site API of `add-public-website-pages` (P8.PUB.01 – 04) lives in `platform/website/public`
(`PublicSiteController` with its readers) and reads the same ports: `WebsiteDirectory` gains
`companyContact` and `publicBranches` (`people`), `WebsiteCatalog` gains `servicesForSite`,
`branchServices` and `homeAvailableAt` (`catalog` — `PublicCatalog` and `HomeService`, which the booking
modal reuses). The per-address limit of the public routes, `@PublicLimit`, is in `platform/rate-limit`; it
asks `StaffSessions`, which `auth` fills at start-up, whether a request carries a valid staff session.

The expense and manual income ledgers of `add-expenses-incomes` (design D1) live in `finance`. `cash-closing`
imports `finance` (categories, the cash-drawer read), so `finance` reaches everything else through ports it
declares in `finance/index.ts`, and the other module registers its implementation in `onModuleInit`; `finance`
imports nothing from `cash-closing` or `sales` (a test pins it). A port with no implementation answers an empty
map; the three that a tested path needs throw at start.

| Port (declared in `finance`)   | Implemented by                                                                                   | Purpose                                                  | Change                 |
| ------------------------------ | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | ---------------------- |
| `CashIncomeDayGate.assertOpen` | `cash-closing` (a wrapper of `DayLock.assertOpen`)                                               | the day lock of a cash income (P7-RULE-16)               | `add-expenses-incomes` |
| `PurchaseLabels.describe`      | `inventory` (`add-purchases`)                                                                    | the description of the purchase expense (P7-RULE-15)     | `add-expenses-incomes` |
| `PayrollRunLinks.runIds`       | `payroll` (`add-payroll-finalize-pay`)                                                           | `links.payroll_run_id` of a source 3 row                 | `add-expenses-incomes` |
| `CashOutDates.origins`         | `cash-closing` (`add-cash-outs-returns`)                                                         | `links.original_expense.cash_out_date` of a source 6 row | `add-expenses-incomes` |
| `PaymentMethodLookup.find`     | `sales` (a wrapper of `PaymentMethods.find`)                                                     | the method check of an income create or edit             | `add-expenses-incomes` |
| `SalesRevenueReads`            | `sales` (`SalesRevenue`)                                                                         | the sales figures of the P&L and report ① (P7-RULE-17)   | `add-pnl`              |
| `CashClosingPnlReads`          | `cash-closing` (a thin class over `DailyClosings.openDays` and the outstanding must-return read) | `days_not_closed` and the outstanding note of the P&L    | `add-pnl`              |
| `PayrollCoverage.monthCovered` | `payroll` (an adapter over `PayrollLock.finalizedRunFor`)                                        | `payroll_finalized` of the P&L; absent = `false`         | `add-pnl`              |

The change adds no advisory lock key: the day lock is `day:<branch_id>:<business_date>` above, and a cash income
takes it through `CashIncomeDayGate`.

The P&L of `add-pnl` (design D1) lives in `finance/pnl/`. It writes nothing new: no table, no advisory lock key, no audit
row, no event. `finance` reads `sales` and `refunds` only through `SalesRevenueReads`, `cash_outs` and `daily_closings`
only through `CashClosingPnlReads` and `CashOutDates`, and `payroll_runs` only through `PayrollCoverage`; each of the three
is implemented by the module named in the table above and registered in its `onModuleInit`. `SalesRevenueReads` and
`CashClosingPnlReads` throw on first use when nothing is registered; `PayrollCoverage` answers `false`.

## Advisory lock keys

Only transaction-level advisory locks, each taken through the one named helper of the module that owns
it, on `hashtextextended(<key>, 0)` (CG-DB-08). A new key gets a row here in the change that adds it.

| Key                               | Helper                              | Module         | Mode                                                                                                      | Added by                     |
| --------------------------------- | ----------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------- |
| `idem:<key>`                      | `Idempotency.run`                   | `platform`     | try, exclusive                                                                                            | `add-foundation-auth-access` |
| `point:code_tables`               | catalogue sync (`sync.code_tables`) | `people`       | exclusive                                                                                                 | `add-foundation-auth-access` |
| `day:<branch_id>:<business_date>` | `DayLock.assertOpen`                | `cash-closing` | shared (P7-RULE-02); the exclusive close comes with `add-daily-closing`                                   | `add-walkin-visit-checkout`  |
| `payroll:<company_id>`            | `PayrollLock` lock helpers          | `payroll`      | shared — Calculate, lookups (P5-RULE-10); exclusive — finalize / reopen (row 54)                          | `add-payroll-runs`           |
| `payref:<method_id>:<reference>`  | `PaymentReferenceLock`              | `sales`        | exclusive                                                                                                 | `add-walkin-visit-checkout`  |
| `receipt:<entity_id>`             | `ReceiptFilesLock.acquire`          | `platform`     | exclusive                                                                                                 | `add-walkin-visit-checkout`  |
| `schedule:<employee_id>`          | `ScheduleLock.acquire`              | `scheduling`   | exclusive — every writer of one employee's patterns and shifts                                            | `add-schedule-patterns`      |
| `attendance:<employee_id>`        | `AttendanceLock.acquire`            | `scheduling`   | exclusive — every writer of one employee's attendance records: own clock-in / clock-out, the job's closes | `add-attendance-clock`       |
| `empcode:<company_id>`            | `EmployeeCodes.lock`                | `people`       | exclusive — every create that reads the highest employee number                                           | `add-employee-management`    |
| `coadmin:<company_id>`            | `CompanyAdmin.lock`                 | `people`       | exclusive — every write that can remove the last active company admin                                     | `add-employee-management`    |
| `allocshares:<company_id>`        | `AllocationLock.take`               | `payroll`      | exclusive — every write of the manual allocation shares                                                   | `add-salaries-pay-tab`       |
| `eligibility:<branch_id>`         | `EligibilityLock.acquire`           | `catalog`      | exclusive — every P2.ELG.02 of one branch                                                                 | `add-service-eligibility`    |
| `commission:<employee_id>`        | `AssignmentLock.acquire`            | `commission`   | exclusive — every write of one employee's assignments (after the payroll lock, before the row locks)      | `add-commission-plans`       |
| `notif:<code>:<occurrence>`       | `NotificationOnceLock.acquire`      | `platform`     | exclusive — one emit with an `occurrence`                                                                 | `add-notifications-inbox`    |
| `bktoken:<sha256 hex>`            | `BookingTokenLock.acquire`          | `booking`      | exclusive, waits — every create of one manage token (before any row lock; API-IDEM-06)                    | `add-staff-booking`          |
| `closure:<branch_id>`             | `lockClosures` (closures repo)      | `platform`     | exclusive — every create or edit of one branch's closures, before the overlap check                       | `fix-exclude-race-500`       |
| `backup:restore`                  | `RestoreLock.acquire`               | `platform`     | exclusive — every restore authorisation and cancel, before the maintenance row and the run row            | `add-backup-restore`         |
| `leave:<employee_id>`             | `LeavesRepository`                  | `scheduling`   | exclusive — every write that runs the EXCLUDE `leaves_no_overlap` (insert, date edit, decision)           | `fix-exclude-race-500`       |
| `att:<entity_type>:<entity_id>`   | `AttachmentsRepository.lockEntity`  | `platform`     | exclusive — `Attachments.link` and `replace` of one entity, before the row locks (API-IDEM-06)            | `add-attachments-upload`     |

Receivable writes (`add-receivables` design D1) take **only the receivable row lock**
(`employee_receivables`, `FOR UPDATE`, first): no day lock and no payroll lock. For a cash-out caller
the order is day lock, cash-out row, receivable row; rows 53 / 54 lock the receivable rows they turn
into pending or paid lines after the payroll lock, in id order.

Payroll run writes (`add-payroll-runs` design D3): Calculate, review writes and cancel take `payroll:<company_id>`
shared first, then the `payroll_runs` row `FOR UPDATE`, then the receivable rows in id order; finalize and reopen
(row 54) take the payroll lock exclusive.

Locks are taken in one order per transaction; the order of each write is in its change's design (for
walk-in checkout: design D4 and D5).

**Row locks of the `catalog` module** (`add-option-services` design D4 · task 2.9 — API-IDEM-06 · CG-DB-08): a write
that touches options or prices takes the `services` row `FOR UPDATE` first, then the option groups and values it
changes, then the variants, then the `service_prices` rows (`FOR UPDATE`, in id order). An options write
(`ServiceOptions.set`) and the price-grid write of `add-service-prices` both start at the service row, so the two
serialise; the DB `EXCLUDE` on `service_prices` stays the last wall.

The single-day shift writes of `add-schedule-roster` (P2.SHF.03 / 04 / 05 / 08 — design D3 · D4) take
`payroll:<company_id>` (shared, first), then `schedule:<employee_id>` (exclusive), then the
`schedule_shifts` rows of the date `FOR UPDATE` (API-IDEM-06 · CG-DB-08). Every check that reads other
rows runs after the schedule lock; the checks that need only the request, the loaded shift and the
clock run before the locks.

## Inside a module

```
apps/api/src/modules/<module>/
├── index.ts          the public surface: what other modules and app.module.ts may import
├── <module>.module.ts
├── <area>/           controllers, services, DTO schemas of one area (platform: system/)
└── repositories/     the only place in the module that imports the Prisma client
```

Cross-cutting code with no business rule lives in `apps/api/src/common/`: config, database, http,
access, logging. The Zod schemas shared with the web app live in `packages/shared` (ADR-001 rule 3).

## The two boundary rules

ADR-001's module boundary rules 1 and 2 bind all code:

1. **A module writes only its own tables.** A cross-module effect goes through the other module's
   service API (its `index.ts`) or an in-process domain event emitted after commit.
2. **No business logic in the web app.** The API is the only writer. Next.js server actions and
   route handlers never read or write data directly.

What enforces them at build time (design D10):

| Check                                                                                         | Rule id                      | Where                                   |
| --------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------- |
| Another module is imported only through its `index.ts`; `app.module.ts` and `src/common/` too | `no-restricted-imports`      | `tools/eslint/boundaries.mjs`           |
| The Prisma client only in a module's `repositories/` and in `src/common/database/`            | `no-restricted-imports`      | `tools/eslint/boundaries.mjs`           |
| The web app imports no Prisma client, no PostgreSQL client and nothing from `apps/api`        | `no-restricted-imports`      | `tools/eslint/boundaries.mjs`           |
| No route handler under `/api` in the web app                                                  | guard                        | `tools/guards/check-web-api-routes.mjs` |
| `$transaction` only in `src/common/database/` (`TransactionRunner`)                           | `no-restricted-syntax`       | `tools/eslint/api.mjs`                  |
| An SDK (pg-boss, nodemailer, openid-client) only in the one folder that wraps it              | `no-restricted-imports`      | `tools/eslint/boundaries.mjs`           |
| Every endpoint carries exactly one access decorator (and `AccessGuard` closes one without)    | `point/one-access-decorator` | `tools/eslint/api.mjs`                  |

What crosses the two modules of `add-foundation-auth-access` without an import cycle: `people`
registers into `platform` at start-up (the audit writer's primary-branch rule, the steps of
`sync.code_tables`, the `employee` target of the access guard; with `add-settings-store` the settings
store's ports `CompanyOfSettings`, `UserNames` and `SettingBranches`; with `add-attachments-upload` the
uploader names `UploaderNames`) and supplies the access guard's
port `GrantSource`; `auth` reads people only through `PeopleDirectory`.

The realtime gateway of `add-realtime-gateway` (`platform/realtime`) reaches `auth` and `people` the same way: `auth` registers
`SocketSessions` (the raw `Cookie` header of an Engine.IO handshake in, the P1-RULE-04 verdict out) and `people` registers
`RealtimeDirectory` (every branch id, for a company-scope reader); `platform` never imports either module. It runs in one API
process on the Socket.IO in-memory adapter — a second instance is the trigger to add an adapter (ADR-008 "Revisit when").

With `add-product-lines`, `inventory` registers into `platform` the check of the `ref:stock_adjustment_reasons`
setting type (port `SettingRefs`: the settings write and reset call it inside their transaction; `platform`
never imports `inventory`, and a `ref:` type without a check stops the start) and the `sync.code_tables` step
`stock adjustment reasons` (order 35).

`people` declares the registry `InvitedUsers` for the INVITED `users` row of a new employee, and
`auth` registers `createInvited(tx, row)` in `onModuleInit` (the `BranchUsage` pattern), so `people`
imports nothing from `auth` and `auth` owns every write to `users` (`add-ci-guards`).

Lint cannot see which tables a repository writes. Rule 1's "own tables only" is kept by the guard
`check-table-ownership` (`tools/guards/`, `add-ci-guards`), which reads the list above, and by review
for writes outside a `repositories/` file.
