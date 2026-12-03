'use client';

import { useTranslations } from 'next-intl';

import { PageHeader } from '@point/ui';

import { TransferDraftForm } from '../../../../../../components/transfers/TransferDraftForm';
import { RefusedPage } from '../../../../../../lib/session/main-query-state';
import { useTransferAccess } from '../../../../../../lib/transfers/access';

// /stock/transfers/new — New transfer (add-stock-transfers spec "The transfers screens" · AD-PERM-02 · design D11 ·
// task 6.3): only with `transfer.create` at a branch, else the forbidden page. Save → P6.TRF.03 → the transfer's
// page, where the DRAFT is sent or cancelled.
export function NewTransferScreen() {
  const t = useTranslations('transfers');
  const access = useTransferAccess();
  if (!access.canCreateAny) return <RefusedPage code="forbidden" />;
  return (
    <div className="mx-auto grid w-full max-w-[960px] gap-6" data-testid="transfer-new-screen">
      <title>{t('new')}</title>
      <PageHeader title={t('new')} />
      <TransferDraftForm />
    </div>
  );
}
