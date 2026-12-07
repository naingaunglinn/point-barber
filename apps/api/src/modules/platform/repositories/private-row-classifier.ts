import { PRIVATE_AUDIT_RULES } from '@point/shared';

import { Prisma } from '../../../generated/prisma/client.js';

// PrivateRowClassifier (add-audit-log-screen design D3 · P8-RULE-06 · owner F10 / C1 / F11 / OC3 · reading 1): the
// SQL condition of each private class over the row alias `a`, built from `PRIVATE_AUDIT_RULES`. A condition is true
// for a row of its class; `AuditVisibility` then asks for the class's key. Every condition is `COALESCE`d to false,
// so a missing jsonb member never turns a row private by accident and never hides it by NULL logic.
//
// A condition reads both images (`before_data` and `after_data`): a row that changes a salary expense to another
// category still names the salary in its other image, so it stays private (departure from D3's `COALESCE(after,
// before)`, recorded in the pull request).

export interface PrivateClass {
  readonly name: 'pay' | 'payExpenses' | 'staffAdvance' | 'employeeDocuments';
  /** One of these codes, held at company scope, opens the class. */
  readonly anyOf: readonly string[];
  /** True for a row that belongs to the class. */
  readonly matches: Prisma.Sql;
}

const startsWithAny = (column: string, prefixes: readonly string[]): Prisma.Sql =>
  Prisma.sql`EXISTS (SELECT 1 FROM unnest(${[...prefixes]}::text[]) AS p(prefix)
                      WHERE starts_with(${Prisma.raw(column)}, p.prefix))`;

/** `->>` of one key of either image equals one of the values. */
const imageHas = (key: string, values: readonly string[]): Prisma.Sql =>
  Prisma.sql`(a.after_data ->> ${key}::text = ANY(${[...values]}::text[])
              OR a.before_data ->> ${key}::text = ANY(${[...values]}::text[]))`;

export class PrivateRowClassifier {
  /**
   * The classes, for a request. `salaryCategoryIds` are the ids of the SALARY system category (`expense_categories`,
   * `system_code` 1); none means the category part of the expenses class is false (design D3).
   */
  static classes(salaryCategoryIds: readonly string[]): readonly PrivateClass[] {
    const { pay, payExpenses, staffAdvance, employeeDocuments } = PRIVATE_AUDIT_RULES;
    const payrollSource = String(payExpenses.payrollSource);
    const advanceType = String(staffAdvance.accountingType);
    return [
      {
        name: 'pay',
        anyOf: pay.anyOf,
        matches: Prisma.sql`COALESCE(a.entity_type = ANY(${[...pay.entityTypes]}::text[])
                              OR ${startsWithAny('a.action', pay.actionPrefixes)}, FALSE)`,
      },
      {
        name: 'payExpenses',
        anyOf: payExpenses.anyOf,
        matches: Prisma.sql`COALESCE(a.entity_type = ${payExpenses.entityType}
                              AND (${imageHas('source', [payrollSource])}
                                   OR ${imageHas('category_id', salaryCategoryIds)}), FALSE)`,
      },
      {
        name: 'staffAdvance',
        anyOf: staffAdvance.anyOf,
        matches: Prisma.sql`COALESCE(
          (a.entity_type = ${staffAdvance.entityType} AND ${imageHas('accounting_type', [advanceType])})
          OR (starts_with(a.action, ${staffAdvance.actionPrefix})
              AND (${imageHas('accounting_type', [advanceType])}
                   OR EXISTS (SELECT 1 FROM cash_outs c
                               WHERE c.id = a.entity_id AND c.accounting_type = ${staffAdvance.accountingType}))),
          FALSE)`,
      },
      {
        name: 'employeeDocuments',
        anyOf: employeeDocuments.anyOf,
        matches: Prisma.sql`COALESCE(
          starts_with(a.action, ${employeeDocuments.actionPrefix})
          OR ((starts_with(a.action, ${employeeDocuments.attachmentActionPrefix})
               OR a.entity_type = ${employeeDocuments.attachmentEntityType})
              AND EXISTS (SELECT 1 FROM attachments t
                           WHERE t.id = a.entity_id AND t.entity_type = ${employeeDocuments.ownerEntityType}
                             AND t.kind = ${employeeDocuments.attachmentKind})),
          FALSE)`,
      },
    ];
  }
}
