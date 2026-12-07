'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';

import { isLocale } from '@point/i18n';
import {
  type EmployeeDto,
  ErrorCode,
  LoginMethod,
  type Problem,
  type SessionDto,
  UiLanguage,
  localized,
} from '@point/shared';
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  DataText,
  DateText,
  ErrorState,
  FormAlert,
  ReadOnlyFields,
  ReasonDialog,
  Skeleton,
  StatusBadge,
  toast,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { useEmployeeSessions, useRevokeAllSessions } from '../../lib/employees/sessions';
import type { EmployeeTabProps } from '../../lib/employees/registry';
import { useCancelInvite, useResendInvite } from '../../lib/employees/writes';
import { screenProblem } from '../../lib/pos/problem';

// The Access tab (add-employee-management spec "The Access tab shows the login state, the invite buttons and the
// devices" · AD-EMP-02 · AD-LOGIN-04 · AD-CONF-01 / 02 · AD-PERM-02 · AD-CMP-05 · P1.EMP.13 – 16 · task 11.1): the
// login e-mail, the login badge, *Invited*, *Invite last sent*, *Activated* and *Last sign-in* as
// `DD/MMM/YYYY h:mm A`, *Locked until* only when set, the language as text; while the login is INVITED
// *Resend invite* (a 429 shows "Try again in N seconds" and the button waits) and *Cancel invite* behind ⋮ with
// its consequence; the devices of P1.EMP.15 with *Log out all devices*, which asks first with the number of
// devices and an optional reason. The tab is registered for a holder of `employee.access_update` in scope only
// (lib/employees/employee-tabs.tsx), so it needs no check of its own.

const NOTHING = '–';
const INVITED = 2;
const METHOD_KEYS = {
  [LoginMethod.GOOGLE]: 'google',
  [LoginMethod.EMAIL_OTP]: 'emailOtp',
} as const;
const COUNTDOWN_STEP_MS = 1000;
const REASON_MAX = 500;

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : { code: 'unknown', request_id: '' };

const dateOf = (value: string | null) =>
  value === null ? NOTHING : <DateText value={value} mode="datetime" />;

/** The seconds left to wait after a 429, counting down once a second; 0 when there is none. */
function useCountdown(): { readonly seconds: number; readonly start: (seconds: number) => void } {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (seconds <= 0) return;
    const timer = setTimeout(() => setSeconds((left) => left - 1), COUNTDOWN_STEP_MS);
    return () => clearTimeout(timer);
  }, [seconds]);
  return { seconds, start: setSeconds };
}

function Devices({ employee }: Readonly<{ employee: EmployeeDto }>) {
  const t = useTranslations('employee');
  const tDevices = useTranslations('devices');
  const tMethod = useTranslations('auth.method');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const sessions = useEmployeeSessions(employee.id);
  const revoke = useRevokeAllSessions(employee.id);
  const [asking, setAsking] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  if (sessions.data === undefined) {
    if (sessions.isError) {
      const { code, request_id } = screenProblem(sessions.error);
      return (
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => sessions.refetch()}
        />
      );
    }
    return (
      <div aria-busy="true" data-testid="employee-devices-loading">
        <Skeleton shape="row" count={2} />
      </div>
    );
  }
  const devices = sessions.data;
  const name = localized(employee, 'name', locale);
  const label = (device: SessionDto) => (
    <span data-testid={`device-row-${device.id}`}>
      <DataText>{device.device_label ?? NOTHING}</DataText>
    </span>
  );
  const method = (device: SessionDto) => tMethod(METHOD_KEYS[device.login_method]);
  const columns: readonly DataTableColumn<SessionDto>[] = [
    { key: 'label', header: t('access.devices'), kind: 'custom', render: label },
    { key: 'method', header: tDevices('column.method'), kind: 'text', value: method },
    {
      key: 'ip',
      header: tDevices('column.ip'),
      kind: 'text',
      value: (device) => device.ip_address ?? NOTHING,
    },
    {
      key: 'signedIn',
      header: tDevices('column.signedIn'),
      kind: 'custom',
      render: (device) => dateOf(device.created_at),
    },
    {
      key: 'lastSeen',
      header: tDevices('column.lastSeen'),
      kind: 'custom',
      render: (device) => dateOf(device.last_seen_at),
    },
  ];

  return (
    <section className="grid gap-3" data-testid="employee-devices">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t('access.devices')}</h2>
        {devices.length === 0 ? null : (
          <Button
            onClick={() => {
              setRefusal(null);
              setAsking(true);
            }}
            data-testid="devices-logout-all"
          >
            {t('devices.logoutAll')}
          </Button>
        )}
      </div>
      {devices.length === 0 ? (
        <p className="text-muted-foreground" data-testid="employee-devices-empty">
          {t('access.noDevices')}
        </p>
      ) : (
        <DataTable
          columns={columns}
          rows={devices}
          rowKey={(device) => device.id}
          card={(device) => ({
            fields: [
              label(device),
              <span key="method" className="text-sm">
                {[method(device), device.ip_address ?? NOTHING].join(' · ')}
              </span>,
              <span key="seen" className="text-sm text-muted-foreground">
                {dateOf(device.last_seen_at)}
              </span>,
            ],
          })}
          userId={employee.user.id}
          storageKey="employee-devices"
        />
      )}
      <ReasonDialog
        open={asking}
        title={t('devices.logoutAll')}
        consequence={t('devices.logoutAllConsequence', { name, count: devices.length })}
        source={{ type: 'free' }}
        note="optional"
        noteMaxLength={REASON_MAX}
        confirmLabel={t('devices.logoutAll')}
        keepLabel={t('devices.keep')}
        destructive
        alert={refusal === null ? undefined : <FormAlert problem={refusal} />}
        onConfirm={async ({ note }) => {
          try {
            await revoke.mutateAsync(note === null || note === undefined ? {} : { reason: note });
            setAsking(false);
            toast.success(t('toast.loggedOut'));
          } catch (error) {
            setRefusal(refusalOf(error));
          }
        }}
        onCancel={() => setAsking(false)}
      />
    </section>
  );
}

export function AccessTab({ employee }: EmployeeTabProps) {
  const t = useTranslations('employee');
  const tList = useTranslations('employee.list.column');
  const tLanguage = useTranslations('common.bilingual');
  const tProfile = useTranslations('profile');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const { user } = employee;
  const resend = useResendInvite(employee.id);
  const cancel = useCancelInvite(employee.id);
  const wait = useCountdown();
  const [confirming, setConfirming] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const name = localized(employee, 'name', locale);
  const language =
    user.ui_language === null ? locale : user.ui_language === UiLanguage.MY ? 'my' : 'en';
  const invited = user.status === INVITED;

  const onResend = async () => {
    setAlert(null);
    try {
      await resend.mutateAsync();
      toast.success(t('toast.inviteSent'));
    } catch (error) {
      if (error instanceof ApiProblem && error.problem.code === ErrorCode.RATE_LIMITED) {
        wait.start(error.problem.retry_after ?? 60);
        return;
      }
      setAlert(refusalOf(error));
    }
  };

  return (
    <div className="grid gap-8" data-testid="employee-access">
      {alert === null ? null : <FormAlert problem={alert} />}
      <section className="grid gap-4">
        <ReadOnlyFields
          fields={[
            { label: t('field.email'), value: user.email },
            { label: tList('login'), value: <StatusBadge table="users" code={user.status} /> },
            { label: t('access.invitedAt'), value: dateOf(user.invited_at) },
            { label: t('access.lastSent'), value: dateOf(user.invite_last_sent_at) },
            { label: t('access.activatedAt'), value: dateOf(user.activated_at) },
            { label: t('access.lastLogin'), value: dateOf(user.last_login_at) },
            ...(user.login_locked_until === null
              ? []
              : [{ label: t('access.lockedUntil'), value: dateOf(user.login_locked_until) }]),
            {
              label: tProfile('field.language'),
              value: tLanguage(language === 'my' ? 'mm' : 'en'),
            },
          ]}
        />
        {invited ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => void onResend()}
              disabled={wait.seconds > 0}
              loading={resend.isPending}
              data-testid="invite-resend"
            >
              {t('invite.resend')}
            </Button>
            <ActionMenu
              data-testid="invite-menu"
              actions={[
                {
                  label: t('invite.cancel'),
                  destructive: true,
                  onPress: () => {
                    setAlert(null);
                    setConfirming(true);
                  },
                  testId: 'invite-cancel',
                },
              ]}
            />
            {wait.seconds > 0 ? (
              <span className="text-sm text-muted-foreground" data-testid="invite-resend-in">
                {t('invite.resendIn', { seconds: wait.seconds })}
              </span>
            ) : null}
          </div>
        ) : null}
      </section>
      <ConfirmDialog
        open={confirming}
        title={t('invite.cancel')}
        consequence={t('invite.cancelConsequence', { name })}
        confirmLabel={t('invite.cancel')}
        destructive
        onConfirm={async () => {
          try {
            await cancel.mutateAsync();
            setConfirming(false);
            toast.success(t('toast.saved'));
          } catch (error) {
            setConfirming(false);
            setAlert(refusalOf(error));
          }
        }}
        onCancel={() => setConfirming(false)}
      />
      <Devices employee={employee} />
    </div>
  );
}
