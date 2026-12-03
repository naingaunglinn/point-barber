'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useMemo, useState } from 'react';

import type { Locale } from '@point/i18n';
import { type CommissionPlan, localized } from '@point/shared';
import { ErrorState, PageHeader, Skeleton, useGuardedRouter } from '@point/ui';

import { PlanForm } from '../../../../../../components/commission/PlanForm';
import { useCommissionAccess } from '../../../../../../lib/commission/access';
import { planValues, updateBody } from '../../../../../../lib/commission/form-values';
import { usePlan, useUpdatePlan } from '../../../../../../lib/commission/queries';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';

// /finance/commission-plans/[id] — a plan (add-commission-plans spec "Edit a plan…" · "A plan is in use…" ·
// "Plan detail lists its assignments" · AD-PAY-04 · AD-FORM-08 · AD-RT-02 · AD-PERM-02 · AD-STATE-01 … 04 ·
// design D9): with `commission.update` the form edits the plan — Save sends only the changed members and the
// `updated_at` it loaded (API-IDEM-04); otherwise every value is text. Without a commission code at company
// scope the forbidden page; an unknown plan is the API's 404. This part (B1) shows the form; the status
// switch, archive, new version and the assignments panel come with part B2.

type Reload = () => Promise<CommissionPlan | undefined>;

/**
 * The form of a plan the user may change. It edits the plan as it was opened — a refetch on window focus
 * does not replace what was typed, and the form sends the `updated_at` it loaded, so an edit made meanwhile
 * by someone else answers 409 `conflict` (AD-RT-02). A save or Reload starts it again from the plan the API
 * answered; so does a newer plan while the form holds no edit.
 */
function Editor({ plan, reload }: Readonly<{ plan: CommissionPlan; reload: Reload }>) {
  const router = useGuardedRouter();
  const access = useCommissionAccess();
  const update = useUpdatePlan(plan.id);
  const [base, setBase] = useState(plan);
  const [version, setVersion] = useState(0);
  const [dirty, setDirty] = useState(false);
  const stored = useMemo(() => planValues(base), [base]);
  const restart = (next: CommissionPlan) => {
    setBase(next);
    setVersion((value) => value + 1);
    setDirty(false);
  };
  useEffect(() => {
    if (!dirty && plan.updated_at !== base.updated_at) restart(plan);
  });
  return (
    <PlanForm
      key={version}
      plan={base}
      defaultValues={stored}
      editable={access.update && base.archived_at === null}
      save={(values) => update.mutateAsync(updateBody(values, stored, base.updated_at))}
      onSaved={restart}
      onCancel={() => router.push('/finance/commission-plans')}
      onReload={async () => {
        const fresh = await reload();
        if (fresh !== undefined) restart(fresh);
      }}
      onDirtyChange={setDirty}
    />
  );
}

export function PlanScreen({ id }: Readonly<{ id: string }>) {
  const t = useTranslations('money.nav');
  const locale = useLocale() as Locale;
  const access = useCommissionAccess();
  const plan = usePlan(id, access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;

  const reload: Reload = async () => (await plan.refetch({ throwOnError: true })).data;

  if (plan.data === undefined) {
    if (plan.isError) {
      const { code, request_id } = screenProblem(plan.error);
      return (
        <MainQueryState error={plan.error}>
          <ErrorState
            problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
            onRetry={() => plan.refetch()}
          />
        </MainQueryState>
      );
    }
    return <Skeleton shape="row" count={3} />;
  }
  const name = localized(plan.data, 'name', locale);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="plan-screen">
      <title>{`${name} · ${t('commission_plans')}`}</title>
      <PageHeader title={name} />
      <Editor plan={plan.data} reload={reload} />
    </div>
  );
}
