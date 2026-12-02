'use client';

import { useTranslations } from 'next-intl';

import { PageHeader, useGuardedRouter } from '@point/ui';

import { PurchaseForm } from '../../../../../../components/purchases/PurchaseForm';
import { usePurchaseAccess } from '../../../../../../lib/purchases/access';
import { RefusedPage } from '../../../../../../lib/session/main-query-state';

// /stock/purchases/new — New purchase (spec "The purchase form" · task 7.3): only with `purchase.create` at a branch,
// else the forbidden page. Save → the new draft's page; Cancel asks "Discard changes?" when edits are unsaved.
export function NewPurchaseScreen() {
  const t = useTranslations('purchases');
  const router = useGuardedRouter();
  const access = usePurchaseAccess();
  if (!access.canCreate) return <RefusedPage code="forbidden" />;
  return (
    <div className="mx-auto grid w-full max-w-[960px] gap-6" data-testid="purchase-new-screen">
      <title>{t('list.new')}</title>
      <PageHeader title={t('list.new')} />
      <PurchaseForm
        onSaved={(purchase) =>
          // After a write the guard is disarmed (add-unsaved-changes-guard D6).
          router.bypass(() => router.push(`/stock/purchases/${purchase.id}`))
        }
        onCancel={() => router.push('/stock/purchases')}
      />
    </div>
  );
}
