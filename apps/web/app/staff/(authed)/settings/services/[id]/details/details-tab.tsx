'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import type { ServiceCategoryDto, ServiceDto } from '@point/shared';
import { ErrorState, Skeleton, useAppForm } from '@point/ui';

import { DetailsFields } from '../../../../../../../components/services/ServiceFields';
import { ServiceFormFrame } from '../../../../../../../components/services/ServiceFormFrame';
import {
  DetailsValues,
  usePricingText,
} from '../../../../../../../components/services/ServiceValues';
import { screenProblem } from '../../../../../../../lib/pos/problem';
import { useServiceAccess } from '../../../../../../../lib/services/access';
import {
  type ServiceFormValues,
  detailsFormSchema,
  serviceValues,
} from '../../../../../../../lib/services/form-values';
import { useServiceCategories } from '../../../../../../../lib/services/queries';
import { useServicePage } from '../../../../../../../lib/services/service-context';
import {
  type ServiceWriteAnswer,
  serviceOf,
  useUpdateService,
} from '../../../../../../../lib/services/service-queries';
import { useStoredService } from '../../../../../../../lib/services/use-stored-service';
import { MainQueryState } from '../../../../../../../lib/session/main-query-state';

// /settings/services/[id]/details — the Details tab in edit mode (add-service-catalogue spec "The service
// page" · "The B3 Manager" · AD-SVC-02 · AD-FORM-04 · AD-PERM-02 · design D11): category, name MM / EN,
// internal description MM / EN, the pricing mode as text, the buffer and Active / Inactive. Save sends only
// the changed members and the `updated_at` it loaded (API-IDEM-04). Without company-scope service.update, or
// on an archived service, every value is text.

const updatedAt = (service: ServiceDto) => service.updated_at;

function DetailsForm({
  service,
  categories,
  stored,
  onSaved,
  onReload,
  onDirtyChange,
}: Readonly<{
  service: ServiceDto;
  categories: readonly ServiceCategoryDto[];
  stored: ServiceFormValues;
  onSaved: (answer: ServiceWriteAnswer) => void;
  onReload: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}>) {
  const update = useUpdateService(service.id);
  const pricing = usePricingText(service);
  const schema = useMemo(
    () => detailsFormSchema(stored, service.updated_at),
    [stored, service.updated_at],
  );
  const form = useAppForm(schema, { defaultValues: stored });
  return (
    <ServiceFormFrame
      form={form}
      testId="service-details-form"
      save={(body) => update.mutateAsync(body)}
      onSaved={onSaved}
      onReload={onReload}
      onDirtyChange={onDirtyChange}
    >
      <DetailsFields form={form} categories={categories} pricing={pricing} edit />
    </ServiceFormFrame>
  );
}

function Editor({
  service,
  reload,
  categories,
}: Readonly<{
  service: ServiceDto;
  reload: () => Promise<ServiceDto>;
  categories: readonly ServiceCategoryDto[];
}>) {
  const { setWarnings } = useServicePage();
  const { base, version, setDirty, restart } = useStoredService(service, updatedAt);
  const stored = useMemo(() => serviceValues(base, []), [base]);
  return (
    <DetailsForm
      key={version}
      service={base}
      categories={categories}
      stored={stored}
      onSaved={(answer) => {
        setWarnings(answer.warnings ?? []);
        restart(serviceOf(answer));
      }}
      onReload={async () => restart(await reload())}
      onDirtyChange={setDirty}
    />
  );
}

export function DetailsTab() {
  const t = useTranslations('services.form');
  const { service, reload } = useServicePage();
  const access = useServiceAccess();
  const categories = useServiceCategories();
  if (categories.data === undefined && categories.isError) {
    const { code, request_id } = screenProblem(categories.error);
    return (
      <MainQueryState error={categories.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => categories.refetch()}
        />
      </MainQueryState>
    );
  }
  if (categories.data === undefined) {
    return (
      <div aria-busy="true" aria-label={t('loading')} data-testid="service-details-loading">
        <Skeleton shape="row" count={5} />
      </div>
    );
  }
  return access.update && service.archived_at === null ? (
    <Editor service={service} reload={reload} categories={categories.data} />
  ) : (
    <DetailsValues service={service} categories={categories.data} />
  );
}
