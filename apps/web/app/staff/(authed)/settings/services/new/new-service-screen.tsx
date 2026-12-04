'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import type { BranchSummary, ServiceCategoryDto } from '@point/shared';
import { ErrorState, PageHeader, Skeleton, useAppForm, useGuardedRouter } from '@point/ui';

import { BranchRows, DetailsFields } from '../../../../../../components/services/ServiceFields';
import { ServiceFormFrame } from '../../../../../../components/services/ServiceFormFrame';
import { BranchSection } from '../../../../../../components/branches/BranchFields';
import { useBranches } from '../../../../../../lib/branches/queries';
import { screenProblem } from '../../../../../../lib/pos/problem';
import { useServiceAccess } from '../../../../../../lib/services/access';
import {
  type ServiceFormValues,
  createFormSchema,
  emptyServiceValues,
} from '../../../../../../lib/services/form-values';
import { useServiceCategories } from '../../../../../../lib/services/queries';
import { useCreateService } from '../../../../../../lib/services/service-queries';
import { MainQueryState, RefusedPage } from '../../../../../../lib/session/main-query-state';

// /settings/services/new — New service (add-service-catalogue spec "The service page" · AD-SVC-02 ·
// AD-FORM-01 … 05 · AD-FORM-08 · design D11 · task 7.5): the Details and Branches sections, with the pricing
// mode shown as "Simple". Only with company-scope service.create, else the forbidden page. Save → P2.SVC.02
// (the service and its ticked branches in one request) → the toast and the new service's Details tab.
// Cancel goes back to the list; leaving with edits asks first.

/** A branch ticked on create sends its row (`branches.<n>`, n counting the ticked rows). */
function tickedIndex(values: ServiceFormValues['branches'], branchId: string): number {
  return values.filter((row) => row.sold).findIndex((row) => row.branch_id === branchId);
}

function NewServiceForm({
  categories,
  branches,
}: Readonly<{ categories: readonly ServiceCategoryDto[]; branches: readonly BranchSummary[] }>) {
  const t = useTranslations('services');
  const router = useGuardedRouter();
  const create = useCreateService();
  const defaults = useMemo(() => emptyServiceValues(branches), [branches]);
  const form = useAppForm(createFormSchema, { defaultValues: defaults });
  const rows = form.watch('branches');
  return (
    <ServiceFormFrame
      form={form}
      testId="service-form"
      save={(body) => create.mutateAsync(body)}
      onSaved={(service) =>
        router.bypass(() => router.push(`/settings/services/${service.id}/details`))
      }
      onCancel={() => router.push('/settings/services')}
    >
      <BranchSection title={t('form.section.details')}>
        <DetailsFields
          form={form}
          categories={categories}
          pricing={t('list.mode.simple')}
          edit={false}
        />
      </BranchSection>
      <BranchSection title={t('form.section.branches')}>
        <BranchRows
          form={form}
          branches={branches}
          modeOf={() => 'edit'}
          errorPrefixOf={(branchId) => {
            const index = tickedIndex(rows, branchId);
            return index < 0 ? undefined : `branches.${index}`;
          }}
        />
      </BranchSection>
    </ServiceFormFrame>
  );
}

export function NewServiceScreen() {
  const t = useTranslations('services');
  const access = useServiceAccess();
  const categories = useServiceCategories(access.create);
  const branches = useBranches(access.create);
  if (!access.create) return <RefusedPage code="forbidden" />;
  const failed = categories.data === undefined && categories.isError ? categories : branches;
  if (failed.data === undefined && failed.isError) {
    const { code, request_id } = screenProblem(failed.error);
    return (
      <MainQueryState error={failed.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => failed.refetch()}
        />
      </MainQueryState>
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="service-new-screen">
      <title>{t('list.new')}</title>
      <PageHeader title={t('list.new')} />
      {categories.data === undefined || branches.data === undefined ? (
        <div aria-busy="true" data-testid="service-new-loading">
          <Skeleton shape="row" count={6} />
        </div>
      ) : (
        <NewServiceForm categories={categories.data} branches={branches.data} />
      )}
    </div>
  );
}
