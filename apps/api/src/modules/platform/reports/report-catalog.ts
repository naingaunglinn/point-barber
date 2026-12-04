import { Injectable } from '@nestjs/common';
import { REPORT_SLUG, type ReportCatalogItem } from '@point/shared';

import type { GrantSet } from '../../../common/access/grant-set.js';
import { ReportRegistry } from './report-registry.js';

/** The export permission whose holders see the Export menu (P8.RPT.01 · #68). */
const EXPORT_CODE = 'data.export';

// ReportCatalog (add-reports-sales task 1.9 · P8.RPT.01 · AD-RPT-04 · RS2 ★ · RS3 ★): the registered reports for
// which the caller holds the report's code at any scope, in order ① – ⑩. A private report (⑦) is listed only to a
// company-scope holder: a branch-scope grant of a private code reaches nothing (P5-RULE-01 · add-reports-operations
// D2). A report that is not registered is absent (reading 4); `export_allowed` is whether the caller holds
// `data.export`.
@Injectable()
export class ReportCatalog {
  constructor(private readonly registry: ReportRegistry) {}

  list(grants: GrantSet): ReportCatalogItem[] {
    const exportAllowed = grants.has(EXPORT_CODE);
    return this.registry
      .all()
      .filter(({ meta }) =>
        meta.level === 'private' ? grants.isCompany(meta.code) : grants.has(meta.code),
      )
      .map(({ meta }) => ({
        key: meta.key,
        number: meta.number,
        path: `/reports/${REPORT_SLUG[meta.key]}`,
        code: meta.code,
        level: meta.level,
        default_preset: meta.defaultPreset,
        filters: [...meta.filters],
        details: [...meta.details],
        export_allowed: exportAllowed,
      }));
  }
}
