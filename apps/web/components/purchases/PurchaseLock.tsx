'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';

import { type Purchase, PurchaseStatus } from '@point/shared';
import { LockBanner } from '@point/ui';

import { type PurchaseFormatters } from '../../lib/purchases/format';
import { useCan } from '../../lib/session/grants';
import { useStockAccess } from '../../lib/stock/access';

// The banner of a finished purchase (spec "The purchase page" · AD-DET-03 · PU6 ★ · task 7.4): POSTED says who and
// when and names the two corrections — a stock adjustment with the reason "Purchase entry error" (the levels
// screen of the first line's branch and product) and, for a wrong amount, the branch's expense in Finance;
// CANCELLED gives the date only (the DTO has no canceller or reason — they are in the Activity rows). A link is
// shown only to a caller who may take that step (AD-PERM-02); otherwise the sentence stands alone.

export function PurchaseLock({
  purchase,
  words,
}: Readonly<{ purchase: Purchase; words: PurchaseFormatters }>) {
  const t = useTranslations('purchases.lock');
  const can = useCan();
  const stock = useStockAccess();
  if (purchase.status === PurchaseStatus.CANCELLED) {
    return (
      <LockBanner
        message={t('cancelled', { date: words.date(purchase.cancelled_at ?? purchase.updated_at) })}
      />
    );
  }
  if (purchase.status !== PurchaseStatus.POSTED) return null;
  const first = purchase.items[0];
  const adjust =
    first !== undefined && stock.canAdjust(first.branch_id)
      ? `/stock/levels?branch=${first.branch_id}&product=${first.product.id}`
      : null;
  const expenses = purchase.totals_by_branch.flatMap((row) =>
    row.expense_id != null && can('expense.view', { branchId: row.branch_id })
      ? [{ branchId: row.branch_id, id: row.expense_id }]
      : [],
  );
  return (
    <div className="grid gap-3" data-testid="purchase-lock">
      <LockBanner
        message={t('posted', {
          name: purchase.posted_by?.display_name ?? '',
          time: words.time(purchase.posted_at ?? purchase.updated_at),
        })}
      />
      <ul className="grid gap-2 text-sm">
        <li>
          {adjust === null ? (
            t('fixQuantity')
          ) : (
            <Link
              href={adjust}
              className="font-semibold text-primary underline"
              data-testid="lock-adjust"
            >
              {t('fixQuantity')}
            </Link>
          )}
        </li>
        <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span>{t('fixAmount')}</span>
          {expenses.map((expense) => (
            <Link
              key={expense.id}
              href={`/finance/expenses/${expense.id}`}
              className="font-semibold text-primary underline"
              data-testid={`lock-expense-${expense.branchId}`}
            >
              {words.branchName(expense.branchId) ?? expense.id}
            </Link>
          ))}
        </li>
      </ul>
    </div>
  );
}
