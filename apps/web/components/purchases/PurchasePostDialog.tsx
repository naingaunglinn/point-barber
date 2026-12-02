'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  type Problem,
  type Purchase,
  ErrorCode,
  moneyFromWire,
  moneyToWire,
  sumMoney,
} from '@point/shared';
import { ConfirmDialog, FormAlert, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { type PurchaseFormatters } from '../../lib/purchases/format';
import { usePostPurchase } from '../../lib/purchases/queries';

// The post confirmation (add-purchases spec "The purchase page" · PU5 ★ · AD-CONF-01 / 02 · owner D1 · D3 · task
// 7.4): one row per branch with its lines, pieces and amount — "recorded as an expense", or "no expense" at 0 —
// the total, "This can't be undone." and the drawer-cash hint that names the Cash Out reason. It sends the shown
// total as `expected_total_amount` and the version it shows. On 409 `total_changed` (or `conflict`) the page loads
// the purchase again, so the dialog shows the new rows under the alert; nothing is posted until the admin
// confirms the numbers he sees.

export interface PurchasePostDialogProps {
  readonly purchase: Purchase;
  readonly words: PurchaseFormatters;
  /** Loads the purchase again after a 409. */
  readonly onReload: () => Promise<unknown>;
  readonly onPosted: (purchase: Purchase) => void;
  readonly onClose: () => void;
}

export function PurchasePostDialog({
  purchase,
  words,
  onReload,
  onPosted,
  onClose,
}: PurchasePostDialogProps) {
  const t = useTranslations('purchases');
  const tWarning = useTranslations('warning');
  const post = usePostPurchase();
  const [alert, setAlert] = useState<Pick<Problem, 'code' | 'request_id'> | 'changed' | null>(null);
  const total = sumMoney(purchase.totals_by_branch.map((row) => moneyFromWire(row.amount)));

  const confirm = async () => {
    setAlert(null);
    try {
      const posted = await post.mutateAsync({
        id: purchase.id,
        body: {
          expected_total_amount: moneyToWire(total),
          expected_updated_at: purchase.updated_at,
        },
      });
      const early = posted.warnings.some((warning) => warning.code === 'previous_month_pnl');
      toast.success(
        early ? `${t('toast.posted')} ${tWarning('previous_month_pnl')}` : t('toast.posted'),
      );
      onPosted(posted);
    } catch (error) {
      if (!(error instanceof ApiProblem)) {
        setAlert({ code: 'unknown', request_id: '' });
      } else if (
        error.problem.code === ErrorCode.TOTAL_CHANGED ||
        error.problem.code === ErrorCode.CONFLICT
      ) {
        setAlert('changed');
        await onReload();
      } else {
        setAlert(error.problem);
      }
    }
  };

  return (
    <ConfirmDialog
      open
      title={t('post.title')}
      consequence={t('post.body')}
      confirmLabel={t('post.confirm')}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <div className="grid gap-3" data-testid="purchase-post-dialog">
        {alert === null ? null : alert === 'changed' ? (
          <p role="alert" className="text-sm text-destructive" data-testid="purchase-post-changed">
            {t('post.totalChanged')}
          </p>
        ) : (
          <FormAlert problem={alert} data-testid="purchase-post-alert" />
        )}
        <ul className="grid gap-1 text-sm">
          {purchase.totals_by_branch.map((row) => (
            <li key={row.branch_id} data-testid={`post-row-${row.branch_id}`}>
              {t(row.amount > 0 ? 'post.branchRow' : 'post.branchRowFree', {
                branch: words.branchName(row.branch_id) ?? '',
                lines: row.line_count,
                quantity: row.quantity,
                amount: words.money(moneyFromWire(row.amount)),
              })}
            </li>
          ))}
        </ul>
        <p className="font-semibold" data-testid="post-total">
          {t('post.total', { amount: words.money(total) })}
        </p>
        <p className="text-sm text-muted-foreground">{t('post.drawerHint')}</p>
      </div>
    </ConfirmDialog>
  );
}
