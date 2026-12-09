'use client';

import { Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { type NotificationType, type Problem } from '@point/shared';
import {
  Button,
  DataText,
  EmptyState,
  ErrorState,
  FormAlert,
  PageHeader,
  Skeleton,
  Switch,
  toast,
} from '@point/ui';

import { ApiProblem } from '../../../../../lib/api/client';
import { useNotificationTypeAccess } from '../../../../../lib/notification-types/access';
import {
  useNotificationTypes,
  useSetNotificationType,
} from '../../../../../lib/notification-types/queries';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /settings/notification-types — Settings › Notification types (add-notifications-inbox spec "Settings ›
// Notification types lets an admin switch types on and off" · AD-NTF-02 · D-NTF-03 · AD-NAV-02 · AD-PERM-02 ·
// AD-STATE-01 … 04 · AD-RT-02 · owner question NT-9 · design D12): the types grouped by category, each with
// its name (`notificationType.name.<code>`, the code itself when there is no such key), who receives it and
// by which permission (read-only text), the part that raises it, and a switch. A mandatory type shows a lock
// and a disabled switch with its sentence. The switches work only with `notification.update` at company
// scope; any other holder reads the same list. A switch sends `expected_updated_at`; a 409 `conflict` shows the
// reload banner and keeps the switch as it was; success shows the toast "Notification type saved".

/** The namespace read with keys built from a type's code, category or rule (the keys are data, not literals). */
type Words = ((key: string) => string) & { has: (key: string) => boolean };

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

function groupsOf(types: readonly NotificationType[]): [number, NotificationType[]][] {
  const groups = new Map<number, NotificationType[]>();
  for (const type of types) groups.set(type.category, [...(groups.get(type.category) ?? []), type]);
  return [...groups.entries()].sort(([a], [b]) => a - b);
}

export function NotificationTypesScreen() {
  const t = useTranslations('notificationType');
  const words = t as unknown as Words;
  const access = useNotificationTypeAccess();
  const types = useNotificationTypes(access.any);
  const change = useSetNotificationType();
  const [conflict, setConflict] = useState(false);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  if (!access.any) return <RefusedPage code="forbidden" />;

  const flip = async (type: NotificationType, enabled: boolean) => {
    setAlert(null);
    setConflict(false);
    setPending(type.code);
    try {
      await change.mutateAsync({ code: type.code, enabled, expected_updated_at: type.updated_at });
      toast.success(t('toast.saved'));
    } catch (error) {
      const refusal = refusalOf(error);
      if (refusal.code === 'conflict') setConflict(true);
      else setAlert(refusal);
    } finally {
      setPending(null);
    }
  };

  const name = (type: NotificationType) =>
    words.has(`name.${type.code}`) ? words(`name.${type.code}`) : type.code;
  const ruleText = (type: NotificationType) => words(`rule.${type.default_recipient_rule}`);

  let content;
  if (types.data === undefined && types.isError) {
    const { code, request_id } = screenProblem(types.error);
    content = (
      <MainQueryState error={types.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => types.refetch()}
        />
      </MainQueryState>
    );
  } else if (types.data === undefined) {
    content = <Skeleton shape="row" count={4} />;
  } else if (types.data.length === 0) {
    content = <EmptyState title={t('title')} />;
  } else {
    content = (
      <div className="grid gap-6">
        {groupsOf(types.data).map(([category, rows]) => (
          <section
            key={category}
            className="grid gap-2"
            aria-label={words(`category.${category}`)}
            data-testid={`notification-type-group-${category}`}
          >
            <h2 className="text-sm font-semibold text-muted-foreground">
              {words(`category.${category}`)}
            </h2>
            <ul className="grid gap-2">
              {rows.map((type) => (
                <li
                  key={type.code}
                  className="grid gap-2 rounded-md border border-border p-3"
                  data-testid={`notification-type-${type.code}`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold" id={`notification-type-name-${type.code}`}>
                      <DataText>{name(type)}</DataText>
                    </span>
                    {type.is_mandatory ? (
                      <Lock
                        role="img"
                        aria-label={t('mandatory')}
                        className="size-4 shrink-0 text-muted-foreground"
                        data-testid={`notification-type-lock-${type.code}`}
                      />
                    ) : null}
                    <span className="ms-auto">
                      <Switch
                        checked={type.enabled}
                        disabled={!access.update || type.is_mandatory || pending === type.code}
                        aria-labelledby={`notification-type-name-${type.code}`}
                        data-testid={`notification-type-switch-${type.code}`}
                        onChange={(enabled) => void flip(type, enabled)}
                      />
                    </span>
                  </div>
                  {type.is_mandatory ? (
                    <p className="text-sm text-muted-foreground">{t('mandatory')}</p>
                  ) : null}
                  <dl className="grid gap-1 text-sm">
                    <div className="flex flex-wrap gap-2">
                      <dt className="text-muted-foreground">{t('column.recipients')}</dt>
                      <dd>{ruleText(type)}</dd>
                    </div>
                    {type.related_code === null ? null : (
                      <div className="flex flex-wrap gap-2">
                        <dt className="text-muted-foreground">{t('column.relatedCode')}</dt>
                        <dd className="font-numeric">{type.related_code}</dd>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <dt className="text-muted-foreground">{t('column.emittedBy')}</dt>
                      <dd>
                        <DataText>{type.emitted_by}</DataText>
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <PageHeader title={t('title')} />
      {conflict ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-md border border-border p-3"
          data-testid="notification-types-conflict"
        >
          <p className="flex-1">{t('conflict')}</p>
          <Button
            data-testid="notification-types-reload"
            onClick={async () => {
              setConflict(false);
              await types.refetch();
            }}
          >
            {t('reload')}
          </Button>
        </div>
      ) : null}
      {alert === null ? null : <FormAlert problem={alert} data-testid="notification-types-alert" />}
      {content}
    </div>
  );
}
