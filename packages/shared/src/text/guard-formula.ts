// The formula-injection guard of CSV and XLSX output (ADR-015 decision 5 · CG-SEC-04 · P8-RULE-08 · add-data-export
// design D7). One pure function, shared by the export writers, the payslip workbook and the import files.

/** The characters that start a formula in a spreadsheet: `=`, `+`, `-`, `@`, TAB and CR. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A text cell that begins with a formula character gets `'` in front; any other text, and every
 * number, boolean, date or null, is returned unchanged (a negative number stays a number).
 */
export function guardFormula<T>(cell: T): T | string {
  return typeof cell === 'string' && FORMULA_START.test(cell) ? `'${cell}` : cell;
}
