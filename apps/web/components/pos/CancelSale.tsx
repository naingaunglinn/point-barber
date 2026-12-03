'use client';

import { ActionMenu, FormAlert, ReasonDialog } from '@point/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

// *Cancel sale* of a product-only sale (AD-RSN-02 · owner PL1 = A · add-product-lines task 7.4 · P4.SAL.11):
// behind the kebab (`ActionMenu`) while `Sale.actions.mark_incomplete` is true, a reason dialog with the
// free-text reason, then `POST /v1/sales/{id}/cancel`. The sale becomes CANCELLED and read-only; nothing
// else moves. A refusal (`payments_exist`, `reason_required` …) is the alert above the kebab.

export interface CancelSaleProps {
  readonly pending: boolean;
  readonly problem?: { readonly code: string; readonly request_id: string } | null;
  readonly onCancel: (reason: string) => void | Promise<unknown>;
}

export function CancelSale({ pending, problem = null, onCancel }: CancelSaleProps) {
  const t = useTranslations('pos.sale.cancel');
  const [asking, setAsking] = useState(false);
  return (
    <div className="grid gap-2" data-testid="sale-actions" aria-busy={pending}>
      {problem !== null && <FormAlert problem={problem} />}
      <div className="flex justify-end">
        <ActionMenu
          data-testid="sale-more"
          actions={[
            {
              label: t('action'),
              destructive: true,
              onPress: () => setAsking(true),
              testId: 'sale-cancel',
            },
          ]}
        />
      </div>
      {asking && (
        <ReasonDialog
          open
          title={t('action')}
          consequence={t('consequence')}
          source={{ type: 'free' }}
          noteLabel={t('reasonLabel')}
          noteMaxLength={1000}
          confirmLabel={t('action')}
          destructive
          onCancel={() => setAsking(false)}
          onConfirm={async (result) => {
            await onCancel(result.note ?? '');
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}
