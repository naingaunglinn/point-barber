'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type Purchase, PurchaseStatus } from '@point/shared';
import { DataText, ErrorState, PageHeader, Skeleton, Stepper, type Step } from '@point/ui';

import { PurchaseActions } from '../../../../../../components/purchases/PurchaseActions';
import { PurchaseForm } from '../../../../../../components/purchases/PurchaseForm';
import { PurchaseLines } from '../../../../../../components/purchases/PurchaseLines';
import { PurchaseLock } from '../../../../../../components/purchases/PurchaseLock';
import { usePurchaseAccess } from '../../../../../../lib/purchases/access';
import { usePurchaseFormatters } from '../../../../../../lib/purchases/format';
import { usePurchase } from '../../../../../../lib/purchases/queries';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { useGrantsMe } from '../../../../../../lib/session/grants';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';

// /stock/purchases/[id] — one purchase (add-purchases spec "The purchase page — steps, send, post, cancel and the
// lock banner" · AD-STK-03 · AD-WIZ-01 · AD-DET-03 · AD-CONF-01 / 02 · AD-RSN-01 · PU4 ★ – PU6 ★ · design D11 ·
// task 7.4): the steps Draft → Sent to admin → Posted; a DRAFT the caller may edit is the draft form with Save and
// the actions beside it; every other purchase shows its lines as text (grouped by branch, the lines of hidden
// branches only counted) — a POSTED or CANCELLED one under the lock banner. The actions come from the purchase's
// own `actions`, so a caller who may not take one never sees it. Without a purchase code the forbidden page.

function steps(
  purchase: Purchase,
  labels: Readonly<Record<'draft' | 'requested' | 'posted', string>>,
): Step[] {
  const requested = purchase.post_requested != null;
  const posted = purchase.status === PurchaseStatus.POSTED;
  return [
    {
      key: 'draft',
      label: labels.draft,
      state: posted || requested ? 'done' : 'current',
    },
    {
      key: 'requested',
      label: labels.requested,
      state: posted ? 'done' : requested ? 'current' : 'todo',
    },
    { key: 'posted', label: labels.posted, state: posted ? 'current' : 'todo' },
  ];
}

function PurchaseDetail({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('purchases');
  const query = usePurchase(id);
  const grants = useGrantsMe();
  const words = usePurchaseFormatters(grants.branches_in_scope);
  // A new key remounts the form on Reload, so the draft is shown as stored.
  const [generation, setGeneration] = useState(0);

  const purchase = query.data;
  if (purchase === undefined && query.error !== null) {
    const { code, request_id } = screenProblem(query.error);
    return (
      <MainQueryState error={query.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => void query.refetch()}
        />
      </MainQueryState>
    );
  }
  if (purchase === undefined) return <Skeleton shape="row" />;

  const reload = async () => {
    await query.refetch();
    setGeneration((value) => value + 1);
  };
  const editable = purchase.status === PurchaseStatus.DRAFT && purchase.actions.can_edit;
  const labels = {
    draft: t('step.draft'),
    requested: t('step.requested'),
    posted: t('step.posted'),
  };
  const request = purchase.post_requested;
  const actions = (held: boolean) => (
    <PurchaseActions
      purchase={purchase}
      words={words}
      held={held}
      onReload={() => query.refetch()}
      onFinished={() => setGeneration((value) => value + 1)}
    />
  );

  return (
    <div className="mx-auto grid w-full max-w-[960px] gap-6" data-testid="purchase-screen">
      <title>{t('page.title')}</title>
      <PageHeader
        title={t('page.title')}
        subtitle={
          <>
            {words.date(purchase.business_date)}
            {purchase.supplier == null ? null : (
              <>
                {' · '}
                <DataText>{purchase.supplier.name}</DataText>
              </>
            )}
            {purchase.invoice_reference == null ? null : (
              <>
                {' · '}
                <DataText>{purchase.invoice_reference}</DataText>
              </>
            )}
          </>
        }
      />
      {purchase.status === PurchaseStatus.CANCELLED ? null : (
        <Stepper steps={steps(purchase, labels)} />
      )}
      {request == null || purchase.status !== PurchaseStatus.DRAFT ? null : (
        <p className="text-sm" data-testid="purchase-requested">
          {t('requested', { name: request.by.display_name, time: words.time(request.at) })}
        </p>
      )}
      <PurchaseLock purchase={purchase} words={words} />
      {editable ? (
        <PurchaseForm
          key={`${purchase.id}:${generation}`}
          purchase={purchase}
          onSaved={() => undefined}
          onReload={() => void reload()}
          renderActions={({ dirty }) => actions(dirty)}
        />
      ) : (
        <>
          <PurchaseLines purchase={purchase} words={words} />
          {purchase.status === PurchaseStatus.DRAFT &&
          (purchase.actions.can_request_post ||
            purchase.actions.can_post ||
            purchase.actions.can_cancel) ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="purchase-actions">
              {actions(false)}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

export function PurchaseScreen({ id }: Readonly<{ id: string }>) {
  const access = usePurchaseAccess();
  if (!access.any) return <RefusedPage code="forbidden" />;
  return <PurchaseDetail id={id} />;
}
