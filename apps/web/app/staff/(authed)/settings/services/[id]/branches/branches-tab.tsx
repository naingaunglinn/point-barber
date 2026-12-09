'use client';

import { useTranslations } from 'next-intl';
import { useMemo } from 'react';

import type { BranchSummary, ServiceDto } from '@point/shared';
import { ErrorState, Skeleton, useAppForm } from '@point/ui';

import { BranchRows } from '../../../../../../../components/services/ServiceFields';
import { ServiceFormFrame } from '../../../../../../../components/services/ServiceFormFrame';
import { useBranches } from '../../../../../../../lib/branches/queries';
import { screenProblem } from '../../../../../../../lib/pos/problem';
import { SERVICE_CODES } from '../../../../../../../lib/services/access';
import {
  type ServiceFormValues,
  branchesFormSchema,
  itemIndexOf,
  serviceValues,
} from '../../../../../../../lib/services/form-values';
import { useServicePage } from '../../../../../../../lib/services/service-context';
import {
  type ServiceWriteAnswer,
  serviceOf,
  useSetServiceBranches,
} from '../../../../../../../lib/services/service-queries';
import { useStoredService } from '../../../../../../../lib/services/use-stored-service';
import { MainQueryState } from '../../../../../../../lib/session/main-query-state';
import { useCan } from '../../../../../../../lib/session/grants';

// /settings/services/[id]/branches — the Branches tab (add-service-catalogue spec "The service page" · "The
// B3 Manager" · "The branch sale switch reaches only the caller's branches" · AD-SVC-02 · AD-LIST-03 ·
// AD-PERM-02 · AD-PERM-04 · design D11): every branch of GET /v1/branches with its Sold switch and duration.
// A branch outside `can('service.update', { branchId })` is text, and one outside the caller's read scope
// shows a dash (the API sends no row for it). Save sends the changed rows only (P2.SVC.06), so the other
// branches stay untouched.

const branchesOf = (service: ServiceDto) => JSON.stringify(service.branches);

function BranchesForm({
  service,
  branches,
  stored,
  editable,
  inScope,
  onSaved,
  onReload,
  onDirtyChange,
}: Readonly<{
  service: ServiceDto;
  branches: readonly BranchSummary[];
  stored: ServiceFormValues;
  editable: (branchId: string) => boolean;
  inScope: (branchId: string) => boolean;
  onSaved: (answer: ServiceWriteAnswer) => void;
  onReload: () => Promise<unknown>;
  onDirtyChange: (dirty: boolean) => void;
}>) {
  const update = useSetServiceBranches(service.id);
  const schema = useMemo(() => branchesFormSchema(stored, editable), [stored, editable]);
  const form = useAppForm(schema, { defaultValues: stored });
  const rows = form.watch('branches');
  return (
    <ServiceFormFrame
      form={form}
      testId="service-branches-form"
      // No row changed: nothing is sent (an empty list would reach the guard with no branch to cover).
      save={(body) =>
        body.items.length === 0 ? Promise.resolve(service) : update.mutateAsync(body)
      }
      onSaved={onSaved}
      onReload={onReload}
      onDirtyChange={onDirtyChange}
    >
      <BranchRows
        form={form}
        branches={branches}
        modeOf={(branchId) => (editable(branchId) ? 'edit' : inScope(branchId) ? 'view' : 'hidden')}
        errorPrefixOf={(branchId) => {
          const index = itemIndexOf(rows, stored.branches, editable, branchId);
          return index < 0 ? undefined : `items.${index}`;
        }}
      />
    </ServiceFormFrame>
  );
}

function Editor({
  service,
  reload,
  branches,
}: Readonly<{
  service: ServiceDto;
  reload: () => Promise<ServiceDto>;
  branches: readonly BranchSummary[];
}>) {
  const can = useCan();
  const { setWarnings } = useServicePage();
  const { base, version, setDirty, restart } = useStoredService(service, branchesOf);
  const stored = useMemo(() => serviceValues(base, branches), [base, branches]);
  const archived = base.archived_at !== null;
  const editable = (branchId: string) => !archived && can('service.update', { branchId });
  const inScope = (branchId: string) => SERVICE_CODES.some((code) => can(code, { branchId }));
  return (
    <BranchesForm
      key={version}
      service={base}
      branches={branches}
      stored={stored}
      editable={editable}
      inScope={inScope}
      onSaved={(answer) => {
        setWarnings(answer.warnings ?? []);
        restart(serviceOf(answer));
      }}
      onReload={async () => restart(await reload())}
      onDirtyChange={setDirty}
    />
  );
}

export function BranchesTab() {
  const t = useTranslations('services.form');
  const { service, reload } = useServicePage();
  const branches = useBranches();
  if (branches.data === undefined && branches.isError) {
    const { code, request_id } = screenProblem(branches.error);
    return (
      <MainQueryState error={branches.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => branches.refetch()}
        />
      </MainQueryState>
    );
  }
  if (branches.data === undefined) {
    return (
      <div aria-busy="true" aria-label={t('loading')} data-testid="service-branches-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  }
  return <Editor service={service} reload={reload} branches={branches.data} />;
}
