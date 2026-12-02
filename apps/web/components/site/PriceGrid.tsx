'use client';

import { useTranslations } from 'next-intl';

import type { Locale } from '@point/i18n';
import {
  formatDuration,
  formatMoney,
  localized,
  moneyFromWire,
  type PublicOptionGrid,
} from '@point/shared';
import { useFormat } from '@point/ui';

// The option grid of an option service (FE-BR-03 · FE-CMP-03 · D-SVC-05): an expandable table with one column per
// option group and a price and a time per sold combination — only the cells the branch sells, never a "from" price.
// A closed `<details>` keeps the page short; its summary is a real button for the keyboard.
export function PriceGrid({
  locale,
  grid,
}: Readonly<{ locale: Locale; grid: PublicOptionGrid }>) {
  const t = useTranslations('site.branch');
  const format = useFormat('PriceGrid');
  if (grid.cells.length === 0) return null;
  return (
    <details data-slot="price-grid" className="group rounded-md border border-border">
      <summary className="flex min-h-12 cursor-pointer items-center px-3 text-base font-medium">
        {t('options_toggle')}
      </summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full border-collapse text-start text-base">
          <thead>
            <tr className="border-b border-border">
              {grid.groups.map((group) => (
                <th key={group.id} scope="col" className="py-2 pe-3 text-start font-semibold">
                  {localized(group, 'name', locale)}
                </th>
              ))}
              <th scope="col" className="py-2 pe-3 text-start font-semibold">
                {t('col_price')}
              </th>
              <th scope="col" className="py-2 text-start font-semibold">
                {t('col_duration')}
              </th>
            </tr>
          </thead>
          <tbody>
            {grid.cells.map((cell) => (
              <tr key={cell.value_ids.join(':')} className="border-b border-border">
                {grid.groups.map((group) => {
                  const value = group.values.find((candidate) =>
                    cell.value_ids.includes(candidate.id),
                  );
                  return (
                    <td key={group.id} className="py-2 pe-3">
                      {value === undefined ? '' : localized(value, 'name', locale)}
                    </td>
                  );
                })}
                <td className="py-2 pe-3 font-numeric">
                  {formatMoney(moneyFromWire(cell.price_amount), format)}
                </td>
                <td className="py-2 font-numeric">
                  {formatDuration(cell.duration_minutes, { locale })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
