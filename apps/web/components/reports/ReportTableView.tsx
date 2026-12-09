'use client';

import { Check } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useMemo } from 'react';

import { isLocale } from '@point/i18n';
import {
  type Mmk,
  type ReportColumn,
  type ReportKey,
  type ReportTable,
  formatPercent,
  localized,
  moneyFromWire,
} from '@point/shared';
import {
  type CardFields,
  DataTable,
  type DataTableColumn,
  DataText,
  DateText,
  MoneyText,
} from '@point/ui';

import {
  type CellContext,
  type CellFormatter,
  type ReportConfig,
  codePath,
} from '../../lib/reports/config';

// A table of a report answer, drawn from its own columns (add-reports-sales spec "The report screen follows one
// layout" · AD-RPT-01 · AD-LIST-02 / 06 · AD-FMT-01 · design D5 / D14): a column's `type` says how a value is
// written — money by `MoneyText` and right-aligned, counts in tabular digits, dates and times by `DateText`,
// a named cell (`{ id, name_mm, name_en }`) in the language of the screen, a missing value as "–". From 768 px a
// table with the totals row the server sent (money columns), below it one card per row. The label of a column is
// `report.<report>.<column>`; a column the language files do not name is shown by its key.

const NOTHING = '—';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The name of a `{ name_mm, name_en }` cell, else its `code`. */
function nameOf(value: Readonly<Record<string, unknown>>, locale: 'my' | 'en'): string | null {
  if (typeof value.name_mm === 'string') {
    return localized(
      {
        name_mm: value.name_mm,
        name_en: typeof value.name_en === 'string' ? value.name_en : null,
      },
      'name',
      locale,
    );
  }
  return typeof value.code === 'string' ? value.code : null;
}

/** The text of a cell that is a name, a list of names, a number, a string or a boolean. */
function plainText(value: unknown, locale: 'my' | 'en'): string | null {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (isRecord(value)) return nameOf(value, locale);
  if (Array.isArray(value)) {
    const names = value.map((item) => plainText(item, locale)).filter((text) => text !== null);
    return names.length === 0 ? null : names.join(', ');
  }
  return null;
}

/** One value of a table, written by its column's `type` or by the report's own formatter; a missing one is "—". */
export function renderCell(
  column: ReportColumn,
  value: unknown,
  formatter: CellFormatter | undefined,
  ctx: CellContext,
  locale: 'my' | 'en',
): ReactNode {
  if (formatter !== undefined) return formatter(value, ctx) ?? NOTHING;
  if (value === null || value === undefined) return NOTHING;
  switch (column.type) {
    case 'money':
      return typeof value === 'number' ? <MoneyText amount={moneyFromWire(value)} /> : NOTHING;
    case 'percent':
      return typeof value === 'number' ? formatPercent(value) : NOTHING;
    case 'date':
      return typeof value === 'string' ? <DateText value={value} /> : NOTHING;
    case 'datetime':
      return typeof value === 'string' ? <DateText value={value} mode="datetime" /> : NOTHING;
    case 'boolean':
      return value === true ? <Check aria-hidden className="size-4" /> : NOTHING;
    case 'count':
    case 'quantity':
    case 'minutes':
      return typeof value === 'number' ? String(value) : NOTHING;
    default: {
      const text = plainText(value, locale);
      return text === null ? NOTHING : <DataText>{text}</DataText>;
    }
  }
}

export interface ReportTableViewProps {
  readonly reportKey: ReportKey;
  readonly table: ReportTable;
  readonly config: ReportConfig;
  /** The detail's sort: `-key` / `key`, with the column → API field map of the detail. */
  readonly sort?: {
    readonly current: string | undefined;
    readonly fields: Readonly<Record<string, string>>;
    readonly onChange: (sort: string) => void;
  };
  readonly userId: string;
  readonly loading?: boolean;
}

interface Row {
  readonly index: number;
  readonly values: Readonly<Record<string, unknown>>;
}

/** The words a report table needs: the language, the label of a column and the writer of a code. */
export function useReportText(reportKey: ReportKey) {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const t = useTranslations('report');
  const tAll = useTranslations();
  const tReports = useTranslations('reports');

  const label = (column: ReportColumn): string => {
    const key = `${reportKey}.${column.key}`;
    return (t as unknown as { has: (key: string) => boolean }).has(key)
      ? (t as unknown as (key: string) => string)(key)
      : column.key;
  };

  const ctx: CellContext = {
    code: (group, code) => {
      const path = codePath(group, code);
      return path === undefined ? String(code) : (tAll as unknown as (key: string) => string)(path);
    },
    inTransit: tReports('inTransit'),
    provisional: tReports('provisional.label'),
  };
  return { locale, label, ctx };
}

export function ReportTableView(props: ReportTableViewProps) {
  const { reportKey, table, config, sort, userId, loading = false } = props;
  const { locale, label, ctx } = useReportText(reportKey);

  const rows: readonly Row[] = useMemo(
    () => table.rows.map((values, index) => ({ index, values })),
    [table.rows],
  );

  const cell = (column: ReportColumn, row: Row): ReactNode =>
    renderCell(
      column,
      row.values[column.key],
      config.cells[`${table.key}.${column.key}`],
      ctx,
      locale,
    );

  const columns: readonly DataTableColumn<Row>[] = table.columns.map((column) => {
    const header = label(column);
    const sortKey = sort?.fields[column.key];
    const base = { key: column.key, header, ...(sortKey === undefined ? {} : { sortKey }) };
    const customised = config.cells[`${table.key}.${column.key}`] !== undefined;
    const allNumbers = rows.every((row) => typeof row.values[column.key] === 'number');
    if (!customised && allNumbers && column.type === 'money') {
      return {
        ...base,
        kind: 'money',
        value: (row): Mmk => moneyFromWire(Number(row.values[column.key])),
      };
    }
    if (!customised && allNumbers && (column.type === 'count' || column.type === 'quantity')) {
      return { ...base, kind: 'qty', value: (row) => Number(row.values[column.key]) };
    }
    return { ...base, kind: 'custom', render: (row) => cell(column, row) };
  });

  const totals = useMemo(() => {
    const sums = table.totals;
    if (sums === null) return undefined;
    return Object.fromEntries(
      table.columns.flatMap((column) => {
        const value = sums[column.key];
        return column.type === 'money' && typeof value === 'number'
          ? [[column.key, moneyFromWire(value)] as const]
          : [];
      }),
    );
  }, [table.columns, table.totals]);

  const cardFields = (row: Row): CardFields => {
    const fields = table.columns.slice(0, 4).map((column) => (
      <span key={column.key} className="flex flex-wrap gap-1">
        <span className="text-muted-foreground">{label(column)}</span>
        <span>{cell(column, row)}</span>
      </span>
    ));
    const [first, second, third, fourth] = fields;
    if (second === undefined) return [first ?? null];
    if (third === undefined) return [first ?? null, second];
    if (fourth === undefined) return [first ?? null, second, third];
    return [first ?? null, second, third, fourth];
  };

  return (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(row) => String(row.index)}
      card={(row) => ({ fields: cardFields(row) })}
      userId={userId}
      storageKey={`report-${reportKey}-${table.key}`}
      loading={loading}
      {...(totals === undefined || Object.keys(totals).length === 0 ? {} : { totals })}
      {...(sort === undefined
        ? {}
        : {
            ...(sort.current === undefined ? {} : { sort: sort.current }),
            onSortChange: sort.onChange,
          })}
    />
  );
}
