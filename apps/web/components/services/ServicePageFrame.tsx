'use client';

import { useLocale, useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type Problem,
  type ServiceDto,
  ServiceStatus,
  type WarningDto,
  localized,
} from '@point/shared';
import {
  type Action,
  ConfirmDialog,
  ErrorState,
  FormAlert,
  PageHeader,
  Skeleton,
  StatusBadge,
  toast,
  useGuardedRouter,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { bookingWarningsOf } from '../../lib/booking/warnings';
import { screenProblem } from '../../lib/pos/problem';
import { useServiceAccess } from '../../lib/services/access';
import { ServiceProvider } from '../../lib/services/service-context';
import { useArchiveService, useService } from '../../lib/services/service-queries';
import { MainQueryState, RefusedPage } from '../../lib/session/main-query-state';
import { BookingWarnings } from '../booking/BookingWarnings';
import { ServiceTabs } from './ServiceTabs';

// The frame of /settings/services/[id]/… (add-service-catalogue spec "The service page" · AD-SVC-02 ·
// AD-LIST-03 · AD-PERM-02 · AD-CONF-02 · AD-STATE-01 … 04 · design D11): the name, the muted badge of an
// INACTIVE service, the Archive action behind the header's ⋮ for company-scope service.delete, the tab links
// and the tab itself. One request loads the service for all three tabs. Without a service code the forbidden
// page; a service outside the read scope is the API's 404. A failed first load shows the error state with
// Retry; a failed load in the background keeps the service already shown, so the form and what was typed
// into it stay.

/** A refusal of the archive; a request that got no answer is `unknown`. */
type Refusal = Pick<Problem, 'code' | 'request_id'>;

function refusalOf(error: unknown): Refusal {
  return error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' };
}

/** The Archive action and its confirm dialog (AD-CONF-02: the title names the action, the consequence, "This can't be undone."). */
function useArchiveAction(
  service: ServiceDto,
  setWarnings: (warnings: readonly WarningDto[]) => void,
): {
  readonly actions: readonly Action[];
  readonly dialog: ReactNode;
} {
  const t = useTranslations('services.archive');
  const locale = useLocale() as Locale;
  const access = useServiceAccess();
  const archive = useArchiveService(service.id);
  const router = useGuardedRouter();
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const close = () => {
    setAsking(false);
    setRefusal(null);
  };
  const actions: readonly Action[] = [
    {
      label: t('action'),
      allowed: access.archive && service.archived_at === null,
      destructive: true,
      testId: 'service-archive',
      onPress: () => {
        setRefusal(null);
        setAsking(true);
      },
    },
  ];
  const dialog = (
    <ConfirmDialog
      open={asking}
      title={t('title')}
      consequence={t('consequence', { name: localized(service, 'name', locale) })}
      confirmLabel={t('confirm')}
      irreversible
      destructive
      onCancel={close}
      onConfirm={async () => {
        setRefusal(null);
        try {
          const answer = await archive.mutateAsync(undefined);
          toast.success(t('done'));
          close();
          // The bookings that still hold the service stay in view with their links (D-BKG-19): the page stays
          // on the archived service instead of going back to the list.
          if (bookingWarningsOf(answer.warnings ?? []).length > 0) {
            setWarnings(answer.warnings ?? []);
            return;
          }
          router.bypass(() => router.push('/settings/services'));
        } catch (error) {
          setRefusal(refusalOf(error));
        }
      }}
    >
      {refusal === null ? null : <FormAlert problem={refusal} />}
    </ConfirmDialog>
  );
  return { actions, dialog };
}

function Loaded({
  service,
  reload,
  children,
}: Readonly<{ service: ServiceDto; reload: () => Promise<ServiceDto>; children: ReactNode }>) {
  const t = useTranslations('services');
  const locale = useLocale() as Locale;
  const [warnings, setWarnings] = useState<readonly WarningDto[]>([]);
  const archive = useArchiveAction(service, setWarnings);
  const name = localized(service, 'name', locale);
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="service-page">
      <title>{name}</title>
      <PageHeader
        title={name}
        subtitle={
          service.archived_at !== null ? (
            <span data-testid="service-archived">{t('page.archived')}</span>
          ) : service.status === ServiceStatus.INACTIVE ? (
            <StatusBadge table="services" code={service.status} />
          ) : undefined
        }
        secondary={archive.actions}
      />
      <ServiceTabs id={service.id} />
      <ServiceProvider value={{ service, reload, setWarnings }}>{children}</ServiceProvider>
      <BookingWarnings warnings={warnings} />
      {archive.dialog}
    </div>
  );
}

export function ServicePageFrame({ id, children }: Readonly<{ id: string; children: ReactNode }>) {
  const access = useServiceAccess();
  // The service is read only for a holder of a service code: nothing is asked for anyone else.
  const service = useService(id, access.any);
  if (!access.any) return <RefusedPage code="forbidden" />;
  if (service.data === undefined && service.isError) {
    const { code, request_id } = screenProblem(service.error);
    return (
      <MainQueryState error={service.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => service.refetch()}
        />
      </MainQueryState>
    );
  }
  if (service.data === undefined) {
    return (
      <div aria-busy="true" data-testid="service-loading">
        <Skeleton shape="row" count={6} />
      </div>
    );
  }
  // A failed load keeps the cached service in `data` (TanStack Query v5), so Reload throws instead: the form
  // then keeps its input and the alert says why.
  const reload = async () => {
    const { data } = await service.refetch({ throwOnError: true });
    if (data === undefined) throw new Error('GET /v1/services/:id answered no service');
    return data;
  };
  return (
    <Loaded service={service.data} reload={reload}>
      {children}
    </Loaded>
  );
}
