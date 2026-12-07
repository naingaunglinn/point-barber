'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  HttpStatus,
  LoginMethod,
  type Problem,
  RevokeReason,
  type SessionDto,
} from '@point/shared';
import {
  Button,
  type CardFields,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  DataText,
  DateText,
  FormAlert,
} from '@point/ui';

import { ApiProblem, setApiHandlers } from '../../lib/api/client';
import { employeeKeys } from '../../lib/employees/employees.keys';
import { useRemoveMySession } from '../../lib/employees/sessions';
import { navigation } from '../../lib/session/navigate';
import { loginUrl } from '../../lib/session/return-to';

// The devices of the signed-in user (add-employee-management spec "My devices lists the user's sign-ins and
// removes one" · AD-LOGIN-04 · AD-NAV-07 · AD-CONF-02 · D-AUTH-05 · P1.ME.03 / 04 · task 11.2): one row per
// unrevoked session — label, sign-in method, IP, signed in, last seen, the marker *This device* on the
// current one and *Remove* on each; cards on a phone. Removing another device asks nothing: one `DELETE`, and
// the row leaves the list. Removing the current device asks first (`devices.removeCurrent.consequence`) and then
// leads to the login screen with the reason "This device was removed" (no 401 handler runs on the way). A 404 —
// the device was removed elsewhere already — reloads the list without an error dialog.

const NOTHING = '–';
const LABEL_SEPARATOR = ': ';
const METHOD_KEYS = {
  [LoginMethod.GOOGLE]: 'google',
  [LoginMethod.EMAIL_OTP]: 'emailOtp',
} as const;

/** A refusal as the page shows it; a request that got no answer is `unknown`. */
type Refusal = Pick<Problem, 'code' | 'request_id'>;

export function DevicesList({
  devices,
  userId,
  reload,
}: Readonly<{
  devices: readonly SessionDto[];
  userId: string;
  reload: () => Promise<unknown>;
}>) {
  const t = useTranslations('devices');
  const tMethod = useTranslations('auth.method');
  const client = useQueryClient();
  const remove = useRemoveMySession();
  const [confirming, setConfirming] = useState<SessionDto | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);

  const removeDevice = async (device: SessionDto) => {
    setAlert(null);
    if (device.is_current) {
      // The next request of this browser answers 401; the login screen is the destination, not the handler's.
      setApiHandlers({});
    }
    try {
      await remove.mutateAsync(device.id);
    } catch (error) {
      if (device.is_current) await reload();
      if (error instanceof ApiProblem && error.status === HttpStatus.NOT_FOUND) {
        await reload();
        return;
      }
      setAlert(error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' });
      return;
    }
    if (device.is_current) {
      navigation.assign(loginUrl({ reason: RevokeReason.DEVICE_REMOVED }));
      return;
    }
    // The row leaves the list at once; the next read confirms it.
    client.setQueryData<SessionDto[]>(employeeKeys.mySessions, (list) =>
      list?.filter((other) => other.id !== device.id),
    );
  };
  const press = (device: SessionDto) =>
    device.is_current ? setConfirming(device) : void removeDevice(device);

  const label = (device: SessionDto) => (
    <span className="grid gap-0.5" data-testid={`device-row-${device.id}`}>
      <span className="font-semibold">
        <DataText>{device.device_label ?? NOTHING}</DataText>
      </span>
      {device.is_current ? (
        <span className="text-sm text-muted-foreground" data-testid={`device-current-${device.id}`}>
          {t('thisDevice')}
        </span>
      ) : null}
    </span>
  );
  const method = (device: SessionDto) => tMethod(METHOD_KEYS[device.login_method]);
  const ip = (device: SessionDto) => device.ip_address ?? NOTHING;

  const columns: readonly DataTableColumn<SessionDto>[] = [
    { key: 'label', header: t('column.device'), kind: 'custom', render: label },
    { key: 'method', header: t('column.method'), kind: 'text', value: method },
    { key: 'ip', header: t('column.ip'), kind: 'text', value: ip },
    {
      key: 'signedIn',
      header: t('column.signedIn'),
      kind: 'custom',
      render: (device) => <DateText value={device.created_at} mode="datetime" />,
    },
    {
      key: 'lastSeen',
      header: t('column.lastSeen'),
      kind: 'custom',
      render: (device) => <DateText value={device.last_seen_at} mode="datetime" />,
    },
    {
      key: 'remove',
      header: '',
      kind: 'custom',
      render: (device) => (
        <Button onClick={() => press(device)} data-testid={`device-remove-${device.id}`}>
          {t('remove')}
        </Button>
      ),
    },
  ];

  return (
    <div className="grid gap-4" data-testid="devices-list">
      {alert === null ? null : <FormAlert problem={alert} />}
      <DataTable
        columns={columns}
        rows={devices}
        rowKey={(device) => device.id}
        card={(device) => ({
          fields: [
            label(device),
            <span key="method" className="text-sm">
              {[method(device), ip(device)].join(' · ')}
            </span>,
            <span key="seen" className="text-sm text-muted-foreground">
              {t('column.lastSeen')}
              {LABEL_SEPARATOR}
              <DateText value={device.last_seen_at} mode="datetime" />
            </span>,
          ] satisfies CardFields,
          action: { label: t('remove'), destructive: true, onPress: () => press(device) },
        })}
        userId={userId}
        storageKey="devices"
      />
      <ConfirmDialog
        open={confirming !== null}
        title={t('remove')}
        consequence={t('removeCurrent.consequence')}
        confirmLabel={t('remove')}
        destructive
        onConfirm={async () => {
          const device = confirming;
          setConfirming(null);
          if (device !== null) await removeDevice(device);
        }}
        onCancel={() => setConfirming(null)}
      />
    </div>
  );
}
