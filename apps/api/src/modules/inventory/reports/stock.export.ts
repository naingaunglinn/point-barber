import { Injectable } from '@nestjs/common';
import { stockReportQuerySchema } from '@point/shared';

import { type ExportSources, ReportExports } from '../../platform/index.js';
import { StockReport } from './stock.report.js';

// The export source of report ⑩ Stock (add-reports-operations part F · design D8 · P8-RULE-08 · P8.EXP.01 ·
// owner F2 / F3): the rows of `detail=movements` with the screen's query and scope — branches of the caller's
// `report_stock` grants — on top of `data.export`. Registered by `InventoryModule` at start; `platform` imports
// nothing from here. No customer, price or pay member is in a movement row.
@Injectable()
export class StockExport {
  constructor(
    private readonly report: StockReport,
    private readonly exports: ReportExports,
  ) {}

  register(sources: ExportSources): void {
    sources.register(
      this.exports.source({
        key: 'stock',
        module: 'report_stock',
        code: 'report_stock.view',
        schema: stockReportQuerySchema,
        table: this.report.movementsExport(),
      }),
    );
  }
}
