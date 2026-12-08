'use client';

import { useTranslations } from 'next-intl';

import { moneyFromWire } from '@point/shared';
import { DataText, MoneyText } from '@point/ui';

import { quantityText } from '../../lib/stock/format';

// The lines of a count as text (add-stock-counts design D13 · AD-DET-03 · AD-LIST-06 · AD-QA-01): the review's
// table and the values of a POSTED / CANCELLED count — product (with SKU, reason and note under it), expected,
// counted and difference as right-aligned tabular digits, a negative difference with its sign (the true minus,
// no new colour — D-UX-02). A plain table at every width: three narrow number columns fit 360 px without a
// horizontal scroll. An uncounted line shows "Not counted" and no difference; the expected and difference
// columns exist only where the caller has values for them (a blind count has none).

export interface CountTableRow {
  readonly key: string;
  readonly name: string;
  readonly sku: string | null;
  readonly expected: number | null;
  readonly counted: number | null;
  readonly difference: number | null;
  readonly reason: string | null;
  readonly note: string | null;
  /** The last unit cost in whole MMK, when the API gives it (a `purchase.view` holder — P6.CNT.06); null shows none. */
  readonly cost?: number | null;
}

const NOTHING = '–';

export function CountTable({
  rows,
  showExpected,
  showCost = false,
  testId,
}: Readonly<{
  rows: readonly CountTableRow[];
  showExpected: boolean;
  /** The *Cost* column (from 768 px; under the product below it) — only where the caller has costs (add-purchases 7.8). */
  showCost?: boolean;
  testId: string;
}>) {
  const t = useTranslations('stock.counts');
  const number = 'w-20 px-2 py-2 text-end tabular-nums font-numeric';
  return (
    <table className="w-full table-fixed border-collapse text-sm" data-testid={testId}>
      <thead>
        <tr className="border-b border-border text-start">
          <th scope="col" className="px-2 py-2 text-start font-semibold">
            {t('review.product')}
          </th>
          {showExpected ? (
            <th scope="col" className={`${number} font-semibold`}>
              {t('review.expected')}
            </th>
          ) : null}
          <th scope="col" className={`${number} font-semibold`}>
            {t('review.counted')}
          </th>
          {showExpected ? (
            <th scope="col" className={`${number} font-semibold`}>
              {t('review.difference')}
            </th>
          ) : null}
          {showCost ? (
            <th scope="col" className={`${number} hidden font-semibold md:table-cell`}>
              {t('review.cost')}
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.key}
            className="border-b border-border align-top"
            data-testid={`count-table-row-${row.key}`}
          >
            <td className="min-w-0 px-2 py-2">
              <div className="grid gap-0.5">
                <span className="font-semibold break-words">
                  <DataText>{row.name}</DataText>
                </span>
                {row.sku === null ? null : (
                  <span className="text-muted-foreground">
                    <DataText>{row.sku}</DataText>
                  </span>
                )}
                {row.reason === null ? null : <span>{row.reason}</span>}
                {row.note === null ? null : (
                  <span className="break-words">
                    <DataText>{row.note}</DataText>
                  </span>
                )}
                {showCost && row.cost !== undefined && row.cost !== null ? (
                  <span
                    className="tabular-nums md:hidden"
                    data-testid={`count-line-cost-${row.key}`}
                  >
                    {t('review.cost')} <MoneyText amount={moneyFromWire(row.cost)} />
                  </span>
                ) : null}
              </div>
            </td>
            {showExpected ? (
              <td className={number}>
                {row.expected === null ? NOTHING : quantityText(row.expected)}
              </td>
            ) : null}
            <td className={number}>
              {row.counted === null ? t('line.notCounted') : quantityText(row.counted)}
            </td>
            {showExpected ? (
              <td className={number}>
                {row.difference === null ? NOTHING : quantityText(row.difference)}
              </td>
            ) : null}
            {showCost ? (
              <td className={`${number} hidden md:table-cell`}>
                {row.cost === undefined || row.cost === null ? (
                  NOTHING
                ) : (
                  <MoneyText amount={moneyFromWire(row.cost)} />
                )}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
