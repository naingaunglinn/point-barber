'use client';

import { useLocale, useTranslations } from 'next-intl';

import { isLocale } from '@point/i18n';
import { type TransferItem, localized } from '@point/shared';
import { DataText, FlagChip } from '@point/ui';

// The lines of a transfer as text (AD-DET-03 — a locked form shows text, not disabled fields · AD-LIST-06 · AD-CMP-05):
// product, the quantity sent and, once received, the quantity received with the line's "Short N" / "Over N" flag.
// Quantities are right-aligned tabular digits.

export function TransferLines({ items }: Readonly<{ items: readonly TransferItem[] }>) {
  const t = useTranslations('transfers');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  return (
    <ul
      className="grid divide-y divide-border rounded-md border border-border"
      data-testid="transfer-lines-text"
    >
      {items.map((item) => (
        <li
          key={item.id}
          className="grid gap-2 p-3 md:grid-cols-[1fr_auto_auto_auto] md:items-center md:gap-6"
          data-testid={`transfer-item-${item.id}`}
        >
          <span className="grid min-w-0 gap-0.5">
            <span className="font-semibold break-words">
              <DataText>{localized(item.product, 'name', locale)}</DataText>
            </span>
            {item.product.sku === null ? null : (
              <span className="text-sm text-muted-foreground">
                <DataText>{item.product.sku}</DataText>
              </span>
            )}
            {item.difference_reason === null ? null : (
              <span className="text-sm">
                <DataText>{item.difference_reason}</DataText>
              </span>
            )}
          </span>
          <span className="tabular-nums md:text-end">
            <span className="text-sm text-muted-foreground md:hidden">{t('field.sent')} </span>
            {item.quantity_sent}
          </span>
          <span className="tabular-nums md:text-end">
            {item.quantity_received === null ? null : (
              <>
                <span className="text-sm text-muted-foreground md:hidden">
                  {t('field.received')}{' '}
                </span>
                {item.quantity_received}
              </>
            )}
          </span>
          <span>
            {item.flag === 'short' && item.difference !== null ? (
              <FlagChip flag="transfer_short" count={Math.abs(item.difference)} />
            ) : null}
            {item.flag === 'over' && item.difference !== null ? (
              <FlagChip flag="transfer_over" count={Math.abs(item.difference)} />
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
