'use client';

import { useLocale, useTranslations } from 'next-intl';

import { isLocale } from '@point/i18n';
import { type Purchase, localized, moneyFromWire } from '@point/shared';
import { DataText, MoneyText } from '@point/ui';

import { type PurchaseFormatters } from '../../lib/purchases/format';

// The lines of a purchase as text, grouped by branch (spec "The purchase page" · AD-DET-03 · P6-RULE-08): a posted,
// cancelled or partly hidden purchase is shown, never a disabled form. Each branch shows its totals; the lines of
// branches outside the caller's scope are only counted ("{n} line(s) at {branch} — hidden"), and the page shows
// no total of the whole when they exist.

export function PurchaseLines({
  purchase,
  words,
}: Readonly<{ purchase: Purchase; words: PurchaseFormatters }>) {
  const t = useTranslations('purchases');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const times = (quantity: number, unitCost: number) =>
    `${quantity} × ${words.money(moneyFromWire(unitCost))}`;
  return (
    <section className="grid gap-4" data-testid="purchase-lines">
      <h2 className="text-lg font-semibold">{t('form.lines')}</h2>
      {purchase.totals_by_branch.map((total) => (
        <div
          key={total.branch_id}
          className="grid gap-2 rounded-md border border-border p-3"
          data-testid={`purchase-branch-${total.branch_id}`}
        >
          <p className="font-semibold">
            {t('form.branchTotal', {
              branch: words.branchName(total.branch_id) ?? '',
              lines: total.line_count,
              quantity: total.quantity,
              amount: words.money(moneyFromWire(total.amount)),
            })}
          </p>
          <ul className="grid divide-y divide-border">
            {purchase.items
              .filter((item) => item.branch_id === total.branch_id)
              .map((item) => (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2"
                >
                  <span className="min-w-0 break-words">
                    <DataText>{localized(item.product, 'name', locale)}</DataText>
                  </span>
                  <span className="flex items-center gap-3 tabular-nums">
                    <span>{times(item.quantity, item.unit_cost_amount)}</span>
                    <span className="font-semibold">
                      <MoneyText amount={moneyFromWire(item.line_total_amount)} />
                    </span>
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {purchase.other_branches.map((other) => (
        <p
          key={other.branch_id}
          className="text-sm text-muted-foreground"
          data-testid={`purchase-hidden-${other.branch_id}`}
        >
          {t('page.hidden', {
            count: other.line_count,
            branch: words.branchName(other.branch_id) ?? t('page.otherBranch'),
          })}
        </p>
      ))}
      {purchase.total_amount === null || purchase.total_amount === undefined ? null : (
        <p className="text-end font-semibold" data-testid="purchase-grand-total">
          {t('post.total', { amount: words.money(moneyFromWire(purchase.total_amount)) })}
        </p>
      )}
    </section>
  );
}
