'use client';

import { useMemo } from 'react';

import type { ServiceDto } from '@point/shared';
import { useAppForm } from '@point/ui';

import { WebsiteFields } from '../../../../../../../components/services/ServiceFields';
import { ServiceFormFrame } from '../../../../../../../components/services/ServiceFormFrame';
import { WebsiteValues } from '../../../../../../../components/services/ServiceValues';
import { useServiceAccess } from '../../../../../../../lib/services/access';
import {
  type ServiceFormValues,
  serviceValues,
  websiteFormSchema,
} from '../../../../../../../lib/services/form-values';
import { useServicePage } from '../../../../../../../lib/services/service-context';
import {
  type ServiceWriteAnswer,
  serviceOf,
  useUpdateService,
} from '../../../../../../../lib/services/service-queries';
import { useStoredService } from '../../../../../../../lib/services/use-stored-service';

// /settings/services/[id]/website — the Website tab in edit mode (add-service-catalogue spec "The service
// page" · AD-SVC-02 · AD-FORM-04 · AD-PERM-02 · design D11): show on website and the public description MM /
// EN (the image comes with task group 9). Save sends only the changed members and the `updated_at` it
// loaded. Without company-scope service.update, or on an archived service, every value is text.

const updatedAt = (service: ServiceDto) => service.updated_at;

function WebsiteForm({
  service,
  stored,
  onSaved,
  onReload,
  onDirtyChange,
}: Readonly<{
  service: ServiceDto;
  stored: ServiceFormValues;
  onSaved: (answer: ServiceWriteAnswer) => void;
  onReload: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}>) {
  const update = useUpdateService(service.id);
  const schema = useMemo(
    () => websiteFormSchema(stored, service.updated_at),
    [stored, service.updated_at],
  );
  const form = useAppForm(schema, { defaultValues: stored });
  return (
    <ServiceFormFrame
      form={form}
      testId="service-website-form"
      save={(body) => update.mutateAsync(body)}
      onSaved={onSaved}
      onReload={onReload}
      onDirtyChange={onDirtyChange}
    >
      <WebsiteFields form={form} />
    </ServiceFormFrame>
  );
}

function Editor({
  service,
  reload,
}: Readonly<{ service: ServiceDto; reload: () => Promise<ServiceDto> }>) {
  const { setWarnings } = useServicePage();
  const { base, version, setDirty, restart } = useStoredService(service, updatedAt);
  const stored = useMemo(() => serviceValues(base, []), [base]);
  return (
    <WebsiteForm
      key={version}
      service={base}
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

export function WebsiteTab() {
  const { service, reload } = useServicePage();
  const access = useServiceAccess();
  return access.update && service.archived_at === null ? (
    <Editor service={service} reload={reload} />
  ) : (
    <WebsiteValues service={service} />
  );
}
