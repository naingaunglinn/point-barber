'use client';

import {
  PRODUCT_LINE_QUANTITY_MAX,
  type SaleItemDto,
  SaleItemLineType,
  formatDuration,
  formatMoney,
  localized,
  moneyFromWire,
} from '@point/shared';
import { Button, EmployeeChip, MoneyText, ReasonDialog, useFormat } from '@point/ui';
import { Minus, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

// The service lines of a sale (AD-POS-04 · AD-POS-11 · AD-RSN-01 · D-VIS-05 · add-walkin-visit-checkout
// task 11.3): name, price, duration and the performer's chip on every line; a removed line stays, struck
// through (the row is kept — D-DAT-05). While `Sale.actions.edit_lines` allows it a line is removed through
// the reason dialog and the screen sends `reason` (design D12). The duration comes from the service list,
// since a sale line stores none. Every "Remove" is named with its line's service ("Remove Haircut" — the
// visible text first, WCAG 2.5.3), so a screen reader tells the buttons apart.
// A PRODUCT line (add-product-lines tasks 7.1 / 7.2 · AD-POS-04) shows its name, `quantity × unit price` and
// the line amount in tabular digits, a quantity stepper (− disabled at 1, + at 100,000; each press is one
// `onQuantity` — one PATCH) and Remove, named with its product.

export interface SaleLinesProps {
  readonly items: readonly SaleItemDto[];
  /** Minutes per `service_id`, from the service list or the quote; a line without one shows none. */
  readonly durations?: ReadonlyMap<string, number>;
  readonly canEdit: boolean;
  readonly onRemove: (itemId: string, reason: string) => void | Promise<unknown>;
  /** One step of a product line's stepper: the new quantity. Absent = no stepper. */
  readonly onQuantity?: (item: SaleItemDto, quantity: number) => void | Promise<unknown>;
  /** True while a line request runs: the stepper waits. */
  readonly busy?: boolean;
}

export function SaleLines({
  items,
  durations,
  canEdit,
  onRemove,
  onQuantity,
  busy = false,
}: SaleLinesProps) {
  const t = useTranslations('pos.lines');
  const tProduct = useTranslations('pos.product');
  const format = useFormat('SaleLines');
  const locale = useLocale() as 'my' | 'en';
  const [removing, setRemoving] = useState<SaleItemDto | null>(null);
  const removingProduct = removing?.line_type === SaleItemLineType.PRODUCT;
  return (
    <>
      <ul className="grid gap-2" data-testid="sale-lines">
        {items.map((item) => {
          const removed = item.removed_at !== null;
          const minutes = item.service_id === null ? undefined : durations?.get(item.service_id);
          const service = localized(item, 'description', locale);
          const product = item.line_type === SaleItemLineType.PRODUCT;
          // The transport fee of a HOME visit is shop income under a lock: no Remove, whatever `canEdit` says
          // (add-home-service-visits design D9 · P4-RULE-04 · AD-PERM-02). The API lists it after the services.
          const fee = item.line_type === SaleItemLineType.TRANSPORT_FEE;
          return (
            <li
              key={item.id}
              className="rounded-md border border-border p-3"
              data-removed={removed}
            >
              <div
                className={removed ? 'flex justify-between line-through' : 'flex justify-between'}
              >
                <span>{service}</span>
                <MoneyText
                  amount={moneyFromWire(product ? item.line_total_amount : item.unit_price_amount)}
                />
              </div>
              {product && (
                <div className="mt-1 flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span className="tabular-nums" data-testid="line-quantity-times">
                    {tProduct('quantity', {
                      quantity: item.quantity,
                      unit: formatMoney(moneyFromWire(item.unit_price_amount), format),
                    })}
                  </span>
                  {!removed && canEdit && onQuantity !== undefined && (
                    <span className="flex items-center gap-1" data-testid="line-stepper">
                      <Button
                        variant="ghost"
                        aria-label={tProduct('fewer', { product: service })}
                        disabled={busy || item.quantity <= 1}
                        onClick={() => onQuantity(item, item.quantity - 1)}
                      >
                        <Minus aria-hidden className="size-4" />
                      </Button>
                      <span
                        className="min-w-8 text-center font-semibold tabular-nums text-foreground"
                        data-testid="line-quantity"
                      >
                        {item.quantity}
                      </span>
                      <Button
                        variant="ghost"
                        aria-label={tProduct('more', { product: service })}
                        disabled={busy || item.quantity >= PRODUCT_LINE_QUANTITY_MAX}
                        onClick={() => onQuantity(item, item.quantity + 1)}
                      >
                        <Plus aria-hidden className="size-4" />
                      </Button>
                    </span>
                  )}
                </div>
              )}
              <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground">
                {minutes !== undefined && <span>{formatDuration(minutes, { locale })}</span>}
                {item.effective_performed_by !== null && (
                  <EmployeeChip name={item.effective_performed_by.display_name} />
                )}
              </div>
              {!removed && canEdit && !fee && (
                <div className="mt-2">
                  <Button
                    variant="ghost"
                    aria-label={[t('remove'), service].join(' ')}
                    onClick={() => setRemoving(item)}
                  >
                    {t('remove')}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {removing !== null && (
        <ReasonDialog
          open
          title={removingProduct ? tProduct('removeTitle') : t('removeTitle')}
          consequence={
            removingProduct
              ? tProduct('removeConsequence', {
                  product: localized(removing, 'description', locale),
                })
              : t('removeConsequence', { service: localized(removing, 'description', locale) })
          }
          source={{ type: 'free' }}
          confirmLabel={t('remove')}
          destructive
          onCancel={() => setRemoving(null)}
          onConfirm={async (result) => {
            await onRemove(removing.id, result.note ?? '');
            setRemoving(null);
          }}
        />
      )}
    </>
  );
}
