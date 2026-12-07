'use client';

import { useTranslations } from 'next-intl';

import { PageHeader, useGuardedRouter } from '@point/ui';

import { PlanForm } from '../../../../../../components/commission/PlanForm';
import { useCommissionAccess } from '../../../../../../lib/commission/access';
import { createBody, emptyPlanValues } from '../../../../../../lib/commission/form-values';
import { useCreatePlan } from '../../../../../../lib/commission/queries';
import { RefusedPage } from '../../../../../../lib/session/main-query-state';

// /finance/commission-plans/new — New plan (add-commission-plans spec "Create a plan" · AD-PAY-04 ·
// AD-PERM-02 · design D9): only with company-scope `commission.create`, else the forbidden page. Save →
// P5.COM.02 → the toast and the new plan's page. Cancel goes back to the list (asking first when the form
// holds edits — AD-FORM-08).
export function NewPlanScreen() {
  const t = useTranslations('commission.form');
  const router = useGuardedRouter();
  const access = useCommissionAccess();
  const create = useCreatePlan();
  if (!access.create) return <RefusedPage code="forbidden" />;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="plan-new-screen">
      <title>{t('newTitle')}</title>
      <PageHeader title={t('newTitle')} />
      <PlanForm
        defaultValues={emptyPlanValues()}
        editable
        save={(values) => create.mutateAsync(createBody(values))}
        onSaved={(plan) => router.bypass(() => router.push(`/finance/commission-plans/${plan.id}`))}
        onCancel={() => router.push('/finance/commission-plans')}
      />
    </div>
  );
}
