'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type Problem, type Purchase, PurchaseLimits } from '@point/shared';
import { Button, FormAlert, ReasonDialog, toast } from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { type PurchaseFormatters } from '../../lib/purchases/format';
import { useCancelPurchase, useRequestPost } from '../../lib/purchases/queries';
import { PurchasePostDialog } from './PurchasePostDialog';

// The actions of a draft purchase, each only for the caller who may take it — the purchase's own `actions` (spec
// "The purchase page" · P6.PUR.03 · AD-PERM-02 · PU4 ★ – PU5 ★): *Send to admin for posting* when the caller can
// send but not post it, *Post purchase* (the confirmation) and *Cancel purchase* (a reason). `held` disables
// them while the form holds edits that are not saved: the post dialog shows the stored lines.

type Refusal = Pick<Problem, 'code' | 'request_id'>;

export interface PurchaseActionsProps {
  readonly purchase: Purchase;
  readonly words: PurchaseFormatters;
  readonly held: boolean;
  readonly onReload: () => Promise<unknown>;
  /** After a post or a cancel: the page shows the finished purchase. */
  readonly onFinished: (purchase: Purchase) => void;
}

export function PurchaseActions({
  purchase,
  words,
  held,
  onReload,
  onFinished,
}: PurchaseActionsProps) {
  const t = useTranslations('purchases');
  const request = useRequestPost();
  const cancel = useCancelPurchase();
  const [dialog, setDialog] = useState<'post' | 'cancel' | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [cancelAlert, setCancelAlert] = useState<Refusal | null>(null);
  const { actions } = purchase;
  const canSend = actions.can_request_post && !actions.can_post;

  const send = async () => {
    setAlert(null);
    try {
      await request.mutateAsync(purchase.id);
      toast.success(t('toast.requested'));
    } catch (error) {
      setAlert(error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' });
    }
  };

  return (
    <>
      {alert === null ? null : <FormAlert problem={alert} data-testid="purchase-action-alert" />}
      {canSend ? (
        <Button
          loading={request.isPending}
          disabled={held}
          onClick={() => void send()}
          data-testid="purchase-send"
        >
          {t('requestPost')}
        </Button>
      ) : null}
      {actions.can_post ? (
        <Button
          variant="primary"
          disabled={held}
          onClick={() => setDialog('post')}
          data-testid="purchase-post"
        >
          {t('post.confirm')}
        </Button>
      ) : null}
      {actions.can_cancel ? (
        <Button
          variant="destructive"
          disabled={held}
          onClick={() => setDialog('cancel')}
          data-testid="purchase-cancel"
        >
          {t('cancel.title')}
        </Button>
      ) : null}
      {dialog === 'post' ? (
        <PurchasePostDialog
          purchase={purchase}
          words={words}
          onReload={onReload}
          onPosted={(posted) => {
            setDialog(null);
            onFinished(posted);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
      <ReasonDialog
        open={dialog === 'cancel'}
        title={t('cancel.title')}
        consequence={t('cancel.body')}
        source={{ type: 'free' }}
        confirmLabel={t('cancel.title')}
        noteMaxLength={PurchaseLimits.CANCEL_REASON_MAX}
        destructive
        {...(cancelAlert === null
          ? {}
          : { alert: <FormAlert problem={cancelAlert} data-testid="purchase-cancel-alert" /> })}
        onConfirm={async ({ note }) => {
          setCancelAlert(null);
          try {
            const cancelled = await cancel.mutateAsync({
              id: purchase.id,
              body: { reason: note ?? '' },
            });
            toast.success(t('toast.cancelled'));
            setDialog(null);
            onFinished(cancelled);
          } catch (error) {
            setCancelAlert(
              error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' },
            );
          }
        }}
        onCancel={() => {
          setCancelAlert(null);
          setDialog(null);
        }}
      />
    </>
  );
}
