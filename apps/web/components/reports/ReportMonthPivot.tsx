'use client';

import { type ReactNode, useMemo } from 'react';

import { type ReportKey, type ReportResult, type ReportTable, formatDate } from '@point/shared';
import { DataText, Skeleton, TABLET, useMinWidth } from '@point/ui';

import { ProvisionalBadge, type ReportConfig } from '../../lib/reports/config';
import { useRestOfDetail } from '../../lib/reports/queries';
import { renderCell, useReportText } from './ReportTableView';

// A table of employees and months drawn as one row per employee and one column per month of the range
// (add-reports-operations spec "The four report screens show their own members" · design D9 · task 7.1): the
// answer's rows come one per employee and month, and are grouped here. The columns are the months of the answer's
// `period`, newest first like the API's rows; a month with no row for the employee shows "—", a month with a
// provisional row carries the "Provisional" badge in its header. Each month cell lists the figures of the table —
// every column except month, employee and the provisional flag — written as the table would write them. Every
// page is loaded first, so a figure on a later page is never shown as missing.

const NOT_FIGURES = ['month', 'employee', 'provisional'];
const MAX_MONTHS = 24;
const NOTHING = '—';

/** `2026-10` for each month from `from` to `to`, newest first. */
function monthsOf(from: string, to: string): readonly string[] {
  let year = Number(from.slice(0, 4));
  let month = Number(from.slice(5, 7));
  const lastYear = Number(to.slice(0, 4));
  const lastMonth = Number(to.slice(5, 7));
  const months: string[] = [];
  while (
    (year < lastYear || (year === lastYear && month <= lastMonth)) &&
    months.length < MAX_MONTHS
  ) {
    months.push(`${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return months.reverse();
}

const idOf = (value: unknown): string =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'string'
    ? value.id
    : '';

type Values = Readonly<Record<string, unknown>>;

export function ReportMonthPivot(
  props: Readonly<{
    reportKey: ReportKey;
    config: ReportConfig;
    answer: ReportResult;
    table: ReportTable;
    /** The query string the first page was asked with (the later pages repeat it with their cursor). */
    query: string;
  }>,
) {
  const { reportKey, config, answer, table, query } = props;
  const { locale, label, ctx } = useReportText(reportKey);
  const wide = useMinWidth(TABLET);
  const rest = useRestOfDetail(reportKey, query, table);

  const months = useMemo(() => monthsOf(answer.period.from, answer.period.to), [answer.period]);
  const rows: readonly Values[] = useMemo(
    () => [...table.rows, ...(rest.data ?? [])],
    [table.rows, rest.data],
  );
  const employees = useMemo(() => {
    const seen = new Map<string, Values>();
    for (const row of rows) {
      const id = idOf(row.employee);
      if (!seen.has(id)) seen.set(id, row);
    }
    return [...seen.entries()].map(([id, first]) => ({ id, first }));
  }, [rows]);
  const provisionalMonths = useMemo(
    () => new Set(rows.filter((row) => row.provisional === true).map((row) => String(row.month))),
    [rows],
  );

  if (rest.isPending && table.next_cursor !== null) return <Skeleton shape="card" />;

  const employeeColumn = table.columns.find((column) => column.key === 'employee');
  const figures = table.columns.filter((column) => !NOT_FIGURES.includes(column.key));
  const monthName = (month: string): string => formatDate(`${month}-01`, { locale }).slice(3);

  const header = (month: string): ReactNode => (
    <span className="flex flex-wrap items-center justify-end gap-1">
      <span>{monthName(month)}</span>
      {provisionalMonths.has(month) ? <ProvisionalBadge text={ctx.provisional} /> : null}
    </span>
  );

  const cell = (employeeId: string, month: string): ReactNode => {
    const found = rows.filter((row) => row.month === month && idOf(row.employee) === employeeId);
    if (found.length === 0) return NOTHING;
    return (
      <div className="grid gap-2">
        {found.map((row, index) => (
          <dl key={index} className="grid gap-1">
            {figures.map((column) => (
              <div
                key={column.key}
                className="flex flex-wrap justify-between gap-2"
                data-testid={`pivot-figure-${column.key}`}
              >
                <dt className="text-muted-foreground">{label(column)}</dt>
                <dd className="font-numeric">
                  {renderCell(
                    column,
                    row[column.key],
                    config.cells[`${table.key}.${column.key}`],
                    ctx,
                    locale,
                  )}
                </dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    );
  };

  const name = (first: Values): ReactNode =>
    employeeColumn === undefined ? (
      <DataText>{idOf(first.employee)}</DataText>
    ) : (
      renderCell(employeeColumn, first.employee, undefined, ctx, locale)
    );

  if (!wide) {
    return (
      <div className="grid gap-3" data-testid="report-pivot">
        {employees.map(({ id, first }) => (
          <section key={id} className="grid gap-3 rounded-md border p-3" data-testid="pivot-row">
            <h3 className="font-semibold">{name(first)}</h3>
            {months.map((month) => (
              <div key={month} className="grid gap-1" data-testid={`pivot-cell-${month}`}>
                <div className="text-sm font-semibold">{header(month)}</div>
                {cell(id, month)}
              </div>
            ))}
          </section>
        ))}
      </div>
    );
  }
  return (
    <div className="overflow-x-auto" data-testid="report-pivot">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left">
            <th scope="col" className="p-2 font-semibold">
              {employeeColumn === undefined ? '' : label(employeeColumn)}
            </th>
            {months.map((month) => (
              <th key={month} scope="col" className="p-2 text-right font-semibold">
                {header(month)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {employees.map(({ id, first }) => (
            <tr key={id} className="border-b align-top" data-testid="pivot-row">
              <th scope="row" className="p-2 text-left font-normal">
                {name(first)}
              </th>
              {months.map((month) => (
                <td key={month} className="p-2" data-testid={`pivot-cell-${month}`}>
                  {cell(id, month)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
