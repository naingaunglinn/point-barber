'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type PickerPurpose,
  type ProductPick,
  StockState,
  localized,
  moneyFromWire,
} from '@point/shared';
import {
  Button,
  DataText,
  EmptyState,
  ErrorState,
  FlagChip,
  MoneyText,
  SearchInput,
  Skeleton,
} from '@point/ui';

import { screenProblem } from '../../lib/pos/problem';
import { quantityText } from '../../lib/stock/format';
import { useProductCategories, useProductPicker } from '../../lib/stock/queries';
import { ChipToggle } from './ChipToggle';

// The product picker every product form uses (add-stock-levels-usage design D8 · D14 · AD-POS-04 ·
// AD-STK-05): search ("Name or SKU", sent 300 ms after the last key — a scanned SKU comes first on the
// server), the category chips and the rows of `GET /v1/products/picker` — name, SKU, the quantity at the
// branch with its flag, and "Recent" on the caller's recent usage products. The form that hosts it (a
// dialog, a bottom sheet on a phone, a panel from 768 px) decides the frame; the usage form (#57 / #59 / #60
// / part B2) uses the same component. Quantities are right-aligned tabular digits. For `purpose` = `sale`
// each row shows the price and "5 in stock" under the name (add-product-lines design D14 · AD-POS-04),
// with the same flags. For `purpose` = `count` the rows show no quantity and no flag: the counter must not see
// the system quantity before the review (add-stock-counts spec "The counter does not see the system quantity
// while counting" · owner D8).

const SEARCH_DELAY_MS = 300;

export interface ProductPickerProps {
  readonly branchId: string;
  readonly purpose: PickerPurpose;
  readonly onPick: (product: ProductPick) => void;
  readonly selectedId?: string;
}

export function ProductPicker({ branchId, purpose, onPick, selectedId }: ProductPickerProps) {
  const t = useTranslations('stock');
  const tProduct = useTranslations('pos.product');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const categories = useProductCategories().data ?? [];
  const picker = useProductPicker({ branchId, purpose, q, categoryId });
  const blind = purpose === 'count';

  // The request follows the box 300 ms after the last key.
  useEffect(() => {
    const timer = setTimeout(() => setQ(text), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  let rows;
  if (picker.data === undefined && picker.error !== null) {
    const { code, request_id } = screenProblem(picker.error);
    rows = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => void picker.refetch()}
      />
    );
  } else if (picker.data === undefined) {
    rows = <Skeleton shape="row" />;
  } else if (picker.data.length === 0) {
    rows = <EmptyState title={t('picker.empty')} />;
  } else {
    rows = (
      <ul className="grid divide-y divide-border rounded-md border border-border">
        {picker.data.map((product) => (
          <li key={product.id}>
            <Button
              variant="ghost"
              fullWidth
              aria-pressed={product.id === selectedId}
              data-testid={`picker-row-${product.id}`}
              onClick={() => onPick(product)}
            >
              <span className="flex w-full items-center justify-between gap-3 text-start">
                <span className="grid min-w-0 gap-0.5">
                  <span className="font-semibold break-words">
                    <DataText>{localized(product, 'name', locale)}</DataText>
                  </span>
                  {product.sku === null || product.sku === undefined ? null : (
                    <span className="text-sm text-muted-foreground">
                      <DataText>{product.sku}</DataText>
                    </span>
                  )}
                  {purpose === 'sale' ? (
                    <span className="flex flex-wrap gap-x-3 text-sm tabular-nums text-muted-foreground">
                      {product.sell_price_amount == null ? null : (
                        <MoneyText amount={moneyFromWire(product.sell_price_amount)} />
                      )}
                      <span>
                        {tProduct('inStock', { quantity: quantityText(product.quantity_on_hand) })}
                      </span>
                    </span>
                  ) : null}
                  {product.recent === true ? (
                    <span className="text-xs font-semibold text-primary">{t('picker.recent')}</span>
                  ) : null}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  {purpose === 'sale' || blind ? null : (
                    <span className="tabular-nums text-end font-semibold">
                      {quantityText(product.quantity_on_hand)}
                    </span>
                  )}
                  {!blind && product.state === StockState.NEGATIVE ? (
                    <FlagChip flag="negative_stock" />
                  ) : null}
                  {!blind && product.state === StockState.LOW ? (
                    <FlagChip flag="low_stock" />
                  ) : null}
                </span>
              </span>
            </Button>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <div className="grid gap-3" data-testid="product-picker">
      <SearchInput
        value={text}
        onChange={setText}
        onSearch={setQ}
        placeholder={t('picker.searchPlaceholder')}
      />
      {categories.length > 1 ? (
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t('levels.filter.allCategories')}
        >
          <ChipToggle pressed={categoryId === ''} onPress={() => setCategoryId('')}>
            {t('levels.filter.allCategories')}
          </ChipToggle>
          {categories.map((category) => (
            <ChipToggle
              key={category.id}
              pressed={categoryId === category.id}
              onPress={() => setCategoryId(category.id)}
            >
              <DataText>{localized(category, 'name', locale)}</DataText>
            </ChipToggle>
          ))}
        </div>
      ) : null}
      {rows}
    </div>
  );
}
