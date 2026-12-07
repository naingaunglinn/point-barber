import { Controller, Get, Query } from '@nestjs/common';
import { ErrorCode, type ReportCatalogItem, type ReportResult } from '@point/shared';

import { Can, Staff } from '../../../common/access/declarations.js';
import { ProblemException } from '../../../common/http/problem.exception.js';
import { RequestContext } from '../../../common/http/request-context.js';
import { ReportCatalog } from './report-catalog.js';
import { ReportsService } from './reports.service.js';

// P8.RPT.01 – .06 (add-reports-sales design D1 · D2): one handler body per report path. The guard declares the
// report's code for any branch (`level: 'shared'` — holders only); the branches the code reaches are then
// resolved by ReportScope, which answers 403 `out_of_scope` for a `branch_id` outside the grant. Report ⑥ (P8.RPT.07,
// `pnl.view`) is added with its own part. ⑦ – ⑩ (P8.RPT.08 – .11, add-reports-operations) join here: ⑦ is `level:
// 'private'` — company scope only, 403 `company_scope_required` for a branch-scope holder of its code.
@Controller('v1/reports')
export class ReportsController {
  constructor(
    private readonly catalog: ReportCatalog,
    private readonly reports: ReportsService,
  ) {}

  private static grants() {
    const grants = RequestContext.current()?.grants;
    if (grants === undefined) throw new ProblemException(ErrorCode.UNAUTHENTICATED, 401);
    return grants;
  }

  /** P8.RPT.01 — any staff: the reports the caller holds a code for. */
  @Get()
  @Staff()
  list(): { items: ReportCatalogItem[] } {
    return { items: this.catalog.list(ReportsController.grants()) };
  }

  /** P8.RPT.02 — ① Sales summary. */
  @Get('sales')
  @Can('report_sales.view', { level: 'shared' })
  sales(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('sales', query, ReportsController.grants());
  }

  /** P8.RPT.03 — ② Barber performance. */
  @Get('barber-performance')
  @Can('report_barber_performance.view', { level: 'shared' })
  barberPerformance(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('barber_performance', query, ReportsController.grants());
  }

  /** P8.RPT.04 — ③ Payments and KBZPay. */
  @Get('payments')
  @Can('report_payments.view', { level: 'shared' })
  payments(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('payments', query, ReportsController.grants());
  }

  /** P8.RPT.05 — ④ Discounts and refunds. */
  @Get('discounts-refunds')
  @Can('report_discounts_refunds.view', { level: 'shared' })
  discountsRefunds(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('discounts_refunds', query, ReportsController.grants());
  }

  /** P8.RPT.06 — ⑤ Daily closing and cash. */
  @Get('closing-cash')
  @Can('report_closing_cash.view', { level: 'shared' })
  closingCash(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('closing_cash', query, ReportsController.grants());
  }

  /** P8.RPT.08 — ⑦ Commission & payroll (private: company scope only). */
  @Get('commission-payroll')
  @Can('report_commission_payroll.view', { level: 'private' })
  commissionPayroll(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('commission_payroll', query, ReportsController.grants());
  }

  /** P8.RPT.09 — ⑧ Attendance & leave. */
  @Get('attendance-leave')
  @Can('report_attendance_leave.view', { level: 'shared' })
  attendanceLeave(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('attendance_leave', query, ReportsController.grants());
  }

  /** P8.RPT.10 — ⑨ Bookings & customers. */
  @Get('bookings-customers')
  @Can('report_bookings_customers.view', { level: 'shared' })
  bookingsCustomers(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('bookings_customers', query, ReportsController.grants());
  }

  /** P8.RPT.11 — ⑩ Stock. */
  @Get('stock')
  @Can('report_stock.view', { level: 'shared' })
  stock(@Query() query: unknown): Promise<ReportResult> {
    return this.reports.answer('stock', query, ReportsController.grants());
  }
}
