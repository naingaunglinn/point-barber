'use client';

import { useTranslations } from 'next-intl';

import { ErrorState, PageHeader, Skeleton } from '@point/ui';

import { DevicesList } from '../../../../../components/employees/DevicesList';
import { useMySessions } from '../../../../../lib/employees/sessions';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState } from '../../../../../lib/session/main-query-state';
import { useMe } from '../../../../../lib/session/use-me';

// /me/devices — My devices (add-employee-management spec "My devices lists the user's sign-ins and removes one" ·
// AD-LOGIN-04 · AD-NAV-07 · P1.ME.03 · task 11.2): open to every signed-in user, reachable from the user menu and
// from /profile. The list and its actions are `DevicesList`; this page loads them and shows the loading and the
// failed states.
export function DevicesScreen() {
  const t = useTranslations('devices');
  const me = useMe().data;
  const sessions = useMySessions();
  let content;
  if (sessions.data === undefined && sessions.isError) {
    const { code, request_id } = screenProblem(sessions.error);
    content = (
      <MainQueryState error={sessions.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => sessions.refetch()}
        />
      </MainQueryState>
    );
  } else if (sessions.data === undefined || me === undefined) {
    content = (
      <div aria-busy="true" data-testid="devices-loading">
        <Skeleton shape="row" count={3} />
      </div>
    );
  } else {
    content = (
      <DevicesList devices={sessions.data} userId={me.user.id} reload={() => sessions.refetch()} />
    );
  }
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6" data-testid="my-devices">
      <title>{t('title')}</title>
      <PageHeader title={t('title')} />
      {content}
    </div>
  );
}
