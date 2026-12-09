'use client';

import { useTranslations } from 'next-intl';

import { type DashboardTile, type Mmk, formatPercent, groupDigits } from '@point/shared';
import { KpiRow, KpiTile, MoneyText } from '@point/ui';

import { tileHref } from '../../lib/dashboard/links';

// The tiles of Home (add-dashboards design D6 · AD-DSH-01 / 02 · owner DS6 / DS11 ★): in the order the API gives
// (P8-RULE-16), each with its label, its value (`text-3xl`, tabular — KpiTile), ▲ / ▼ with the percent and "vs yesterday"
// / "vs last month" — never colour alone — and the report behind it. A tile with no previous value shows no comparison
// (`change_percent` null). A tile whose value is not a number (the branch comparison and the top barbers, part C1) is
// drawn by its own component, not here.

const valueOf = (tile: DashboardTile & { readonly value: number | null }) => {
  if (tile.value === null) return '–';
  if (tile.unit === 'money') return <MoneyText amount={BigInt(tile.value) as Mmk} />;
  if (tile.unit === 'percent')
    return <span className="font-numeric">{formatPercent(tile.value)}</span>;
  return <span className="font-numeric">{groupDigits(BigInt(tile.value) as Mmk)}</span>;
};

export function TileGrid({ tiles }: Readonly<{ tiles: readonly DashboardTile[] }>) {
  const t = useTranslations('dashboard');
  return (
    <KpiRow>
      {tiles.map((tile) => {
        const { value } = tile;
        if (value !== null && typeof value !== 'number') return null;
        const href = tileHref(tile.link);
        const change = tile.comparison?.change_percent ?? null;
        return (
          <div key={tile.key} data-testid={`home-tile-${tile.key}`}>
            <KpiTile
              label={t(`tile.${tile.key}`)}
              value={valueOf({ ...tile, value })}
              updatedAt={tile.as_of}
              {...(change === null
                ? {}
                : {
                    comparison: {
                      direction: change < 0 ? 'down' : 'up',
                      percent: formatPercent(Math.abs(change)),
                      label: tile.key.endsWith('_today')
                        ? t('compare.yesterday')
                        : t('compare.lastMonth'),
                    },
                  })}
              {...(href === undefined ? {} : { href })}
            />
          </div>
        );
      })}
    </KpiRow>
  );
}
