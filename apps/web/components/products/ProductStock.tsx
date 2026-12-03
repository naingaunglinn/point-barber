'use client';

import { useLocale, useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import { type BranchStockSummary, StockState, localized } from '@point/shared';
import { DataTable, type DataTableColumn, DataText, FlagChip } from '@point/ui';

import { useMe } from '../../lib/session/use-me';
import { quantityText } from '../../lib/stock/format';

// "Stock by branch" of the product page (add-product-catalogue spec "The product page …" · AD-STK-01 ·
// AD-CMP-06 · design D11b): one row per `branches[]` item — the branch, the quantity in tabular digits with
// the flag Negative stock / Low stock, the effective threshold and the quantities in transit to and from the
// branch. The rows are the branches in the viewer's scope (P6.PRD.04).

const NOTHING = '–';

export function ProductStock({ branches }: Readonly<{ branches: readonly BranchStockSummary[] }>) {
  const t = useTranslations('products.stock');
  const locale = useLocale() as Locale;
  const me = useMe().data;
  const branchName = (id: string) => {
    const branch = me?.branches_in_scope.find((item) => item.id === id);
    return branch === undefined ? NOTHING : localized(branch, 'name', locale);
  };
  const quantityCell = (row: BranchStockSummary) => (
    <span className="flex items-center justify-end gap-2">
      {row.state === StockState.NEGATIVE ? <FlagChip flag="negative_stock" /> : null}
      {row.state === StockState.LOW ? <FlagChip flag="low_stock" /> : null}
      <span className="font-semibold tabular-nums" data-testid={`stock-quantity-${row.branch_id}`}>
        {quantityText(row.quantity_on_hand)}
      </span>
    </span>
  );
  const columns: readonly DataTableColumn<BranchStockSummary>[] = [
    {
      key: 'branch',
      header: t('column.branch'),
      kind: 'text',
      value: (row) => branchName(row.branch_id),
    },
    { key: 'quantity', header: t('column.quantity'), kind: 'custom', render: quantityCell },
    {
      key: 'threshold',
      header: t('column.threshold'),
      kind: 'text',
      value: (row) =>
        row.effective_threshold === null ? NOTHING : String(row.effective_threshold),
    },
    {
      key: 'incoming',
      header: t('column.incoming'),
      kind: 'qty',
      value: (row) => row.incoming_quantity,
    },
    {
      key: 'outgoing',
      header: t('column.outgoing'),
      kind: 'qty',
      value: (row) => row.outgoing_in_transit_quantity,
    },
  ];
  return (
    <section
      className="grid gap-3"
      data-testid="product-stock"
      aria-labelledby="product-stock-title"
    >
      <h2 id="product-stock-title" className="text-lg font-semibold">
        {t('title')}
      </h2>
      {branches.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <DataTable
          columns={columns}
          rows={branches}
          rowKey={(row) => row.branch_id}
          card={(row) => ({
            fields: [
              <DataText key="branch">{branchName(row.branch_id)}</DataText>,
              quantityCell(row),
              <span key="threshold" className="flex gap-2">
                <span className="text-muted-foreground">{t('column.threshold')}</span>
                <span className="tabular-nums">
                  {row.effective_threshold === null ? NOTHING : row.effective_threshold}
                </span>
              </span>,
            ],
          })}
          userId={me?.user.id ?? ''}
          storageKey="product-stock"
        />
      )}
    </section>
  );
}
