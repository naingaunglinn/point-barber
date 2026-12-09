'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { isLocale } from '@point/i18n';
import type { AuditEvent, AuditEventListItem } from '@point/shared';
import { Button, DataText, DateText, Drawer, ErrorState, Skeleton, useFormat } from '@point/ui';

import { formatAuditValue, NOTHING } from '../../lib/audit/format';
import { useAuditEvent } from '../../lib/audit/queries';
import { screenProblem } from '../../lib/pos/problem';
import { AuditActionCode } from './AuditActionCode';
import { useEntityLabel, useFieldLabel } from './labels';

// One audit row in a drawer (add-audit-log-screen spec "The detail drawer shows the human-labelled change, the
// reason and the record link" · AD-AUD-01 · AD-NAV-06 · AL4 · AL6 · AL9 ★ · design D8): addressable as
// `?drawer=audit:<id>`, read-only. The row the list holds shows at once; the detail (P8.AUD.02) is read by id,
// so a link to a row outside the loaded page opens too. Each change reads "label: before → after" — the label of
// `field.<table>.<column>` or the column name — with values formatted by the suffix of the field; below the
// changes: the visible rows of the same request, and the redacted images, collapsed.

export interface AuditDetailDrawerProps {
  readonly id: string;
  /** The row of the list, when it is on the loaded page. */
  readonly known: AuditEventListItem | undefined;
  /** Opens another row (a *Same request* entry). */
  readonly onOpen: (id: string) => void;
  readonly onClose: () => void;
}

/** Only a path of this app is a record link: a value of another shape (a scheme, `//host`) is not followed. */
const recordPath = (path: string | null): string | null =>
  path !== null && /^\/(?!\/)/.test(path) ? path : null;

const pretty = (image: unknown) => JSON.stringify(image, null, 2);

export function AuditDetailDrawer({ id, known, onOpen, onClose }: AuditDetailDrawerProps) {
  const t = useTranslations('audit');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const { profile } = useFormat('AuditDetailDrawer');
  const entityLabel = useEntityLabel();
  const fieldLabel = useFieldLabel();
  const read = useAuditEvent(id);
  const event: AuditEvent | undefined = read.data;
  const row: AuditEventListItem | undefined = event ?? known;
  const words = { locale, profile, yes: t('value.yes'), no: t('value.no') };

  let body: ReactNode;
  if (row !== undefined) {
    const facts: readonly (readonly [string, ReactNode])[] = [
      [t('drawer.time'), <DateText key="time" value={row.occurred_at} mode="datetime" />],
      [
        t('drawer.actor'),
        row.actor === null ? (
          t('system')
        ) : (
          <DataText key="actor">{row.actor.display_name}</DataText>
        ),
      ],
      ...(row.device_label === null
        ? []
        : ([[t('drawer.device'), <DataText key="device">{row.device_label}</DataText>]] as const)),
      [t('drawer.source'), t(`source.${row.source}`)],
      [t('column.action'), <AuditActionCode key="action" action={row.action} />],
      [t('column.entity'), entityLabel(row.entity_type)],
      ...(row.reason === null
        ? []
        : ([[t('drawer.reason'), <DataText key="reason">{row.reason}</DataText>]] as const)),
    ];
    body = (
      <div className="grid gap-5" data-testid="audit-drawer">
        <dl className="grid gap-3">
          {facts.map(([label, value]) => (
            <div key={label} className="grid gap-0.5">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {recordPath(row.link_path) === null ? null : (
          <p>
            <Link
              href={recordPath(row.link_path) ?? '/'}
              className="font-semibold text-primary underline"
            >
              {t('drawer.openRecord')}
            </Link>
          </p>
        )}
        <section className="grid gap-2" aria-labelledby={`audit-changes-${id}`}>
          <h3 id={`audit-changes-${id}`} className="font-semibold">
            {t('drawer.changes')}
          </h3>
          {event === undefined ? (
            read.isError ? null : (
              <Skeleton shape="row" count={2} />
            )
          ) : event.changes.length === 0 ? (
            <p className="text-muted-foreground">{t('drawer.noChanges')}</p>
          ) : (
            <ul className="grid gap-2">
              {event.changes.map((change) => (
                <li
                  key={change.field}
                  className="break-words"
                  data-testid={`audit-change-${change.field}`}
                >
                  <DataText>
                    {t('drawer.change', {
                      label: fieldLabel(change.label_key, change.field),
                      before: formatAuditValue(change.field, change.before, words),
                      after: formatAuditValue(change.field, change.after, words),
                    })}
                  </DataText>
                </li>
              ))}
            </ul>
          )}
        </section>
        {event === undefined || event.related.length === 0 ? null : (
          <section className="grid gap-2" aria-labelledby={`audit-same-${id}`}>
            <h3 id={`audit-same-${id}`} className="font-semibold">
              {t('drawer.sameRequest')}
            </h3>
            <ul className="grid gap-2">
              {event.related.map((other) => (
                <li key={other.id}>
                  <Button
                    variant="secondary"
                    fullWidth
                    onClick={() => onOpen(other.id)}
                    className="h-auto flex-wrap justify-start gap-x-3 gap-y-1 py-2 text-start"
                    data-testid={`audit-related-${other.id}`}
                  >
                    <AuditActionCode action={other.action} />
                    <span>{entityLabel(other.entity_type)}</span>
                    <span className="text-sm text-muted-foreground">
                      {t(`source.${other.source}`)}
                    </span>
                    <span className="ms-auto text-sm">
                      <DateText value={other.occurred_at} mode="datetime" />
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {event === undefined ? null : (
          <details data-testid="audit-raw" className="rounded-md border border-border p-3">
            <summary className="min-h-11 cursor-pointer font-semibold">{t('drawer.raw')}</summary>
            <div className="grid gap-3 pt-2">
              {(
                [
                  ['drawer.before', event.before_data],
                  ['drawer.after', event.after_data],
                ] as const
              ).map(([label, image]) => (
                <div key={label} className="grid gap-1">
                  <span className="text-sm text-muted-foreground">{t(label)}</span>
                  <pre className="overflow-x-auto rounded-md bg-muted p-3 text-sm">
                    {image === null ? NOTHING : pretty(image)}
                  </pre>
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    );
  } else if (read.isError) {
    const { code, request_id } = screenProblem(read.error);
    body = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => void read.refetch()}
      />
    );
  } else {
    body = <Skeleton shape="row" count={3} />;
  }

  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('drawer.title')}
      urlKey={`audit:${id}`}
    >
      {body}
    </Drawer>
  );
}
