import { Injectable } from '@nestjs/common';
import { bookingsCustomersQuerySchema } from '@point/shared';

import { type ExportSources, ReportExports } from '../../platform/index.js';
import { BookingsCustomersReport } from './bookings-customers.report.js';

// The export source of report ⑨ Bookings & customers (add-reports-operations part F · design D8 · P8-RULE-08 ·
// P8.EXP.01 · owner F2 / F3 · owner C1): the rows of `detail=bookings` with the screen's query and scope — branches
// of the caller's `report_bookings_customers` grants — on top of `data.export`. No customer phone and no customer
// member is in a row (the screen's columns are the file's columns). Registered by `BookingModule` at start.
@Injectable()
export class BookingsCustomersExport {
  constructor(
    private readonly report: BookingsCustomersReport,
    private readonly exports: ReportExports,
  ) {}

  register(sources: ExportSources): void {
    sources.register(
      this.exports.source({
        key: 'bookings_customers',
        module: 'report_bookings_customers',
        code: 'report_bookings_customers.view',
        schema: bookingsCustomersQuerySchema,
        table: this.report.bookingsExport(),
      }),
    );
  }
}
