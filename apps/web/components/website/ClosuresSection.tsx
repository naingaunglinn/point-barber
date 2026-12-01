'use client';

import { CalendarClock, CircleCheck, CircleDot, CircleSlash } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type BranchClosure,
  type ClosureResult,
  formatDate,
  localized,
  todayMmt,
} from '@point/shared';
import {
  Button,
  ConfirmDialog,
  DataText,
  EmptyState,
  ErrorState,
  FormAlert,
  Skeleton,
  Switch,
  useNow,
} from '@point/ui';

import { ApiProblem } from '../../lib/api/client';
import { screenProblem } from '../../lib/pos/problem';
import { useLiveToast } from '../../lib/website/live-toast';
import { useArchiveClosure, useClosures, useUpdateClosure } from '../../lib/website/queries';
import { AffectedBookings } from './AffectedBookings';
import { ClosureDialog } from './ClosureDialog';

// The closures of a branch (spec "The branch screen keeps the public card, the weekly hours and the
// closures" · P8.WEB.05 – 08 · P8-RULE-12 · owner F8 · AD-CONF-01 / 02 · AD-STATE-01 … 04 · task 7.5): the
// current and upcoming closures with their states, *Show past and deleted*, *Add closure* and *Edit* in a
// dialog, *End today* on a current closure (sends `end_date` = today), *Delete* on an upcoming closure or
// one starting today — each asks first. After a save the screen lists the bookings inside the closure; the
// closures are never cancelled bookings (nothing is sent to anyone). Every save shows the live toast.

const STATE_ICON = {
  upcoming: CalendarClock,
  current: CircleDot,
  ended: CircleCheck,
  archived: CircleSlash,
} as const;

type Refusal = ReturnType<typeof screenProblem>;

interface Handlers {
  readonly today: string;
  readonly onEdit: (closure: BranchClosure) => void;
  readonly onSaved: (result?: ClosureResult) => void;
  readonly onRefused: (error: unknown) => void;
}

function ClosureRow({
  closure,
  editable,
  today,
  onEdit,
  onSaved,
  onRefused,
}: Readonly<{ closure: BranchClosure; editable: boolean } & Handlers>) {
  const t = useTranslations('website.closures');
  const tAction = useTranslations('common.action');
  const locale = useLocale() as Locale;
  const update = useUpdateClosure(closure.id);
  const archive = useArchiveClosure(closure.id);
  const [asking, setAsking] = useState<'end' | 'delete' | null>(null);
  const Icon = STATE_ICON[closure.state];
  const open = closure.state === 'upcoming' || closure.state === 'current';
  const canEnd = open && closure.state === 'current' && closure.end_date > today;
  const canDelete =
    closure.state === 'upcoming' || (closure.state === 'current' && closure.start_date === today);
  const dates = `${formatDate(closure.start_date, { locale })} – ${formatDate(closure.end_date, { locale })}`;
  const run = async (action: () => Promise<ClosureResult | unknown>) => {
    setAsking(null);
    try {
      const result = await action();
      onSaved(isResult(result) ? result : undefined);
    } catch (error) {
      onRefused(error);
    }
  };
  return (
    <li className="grid gap-2 py-3" data-testid={`website-closure-row-${closure.id}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold" data-testid="website-closure-dates">
          {dates}
        </span>
        <span
          className="inline-flex items-center gap-1 text-sm text-muted-foreground"
          data-testid="website-closure-state"
          data-state={closure.state}
        >
          <Icon aria-hidden className="size-4 shrink-0" />
          {t(`state.${closure.state}`)}
        </span>
      </div>
      <p className="break-words">
        <DataText>{localized(closure, 'notice', locale)}</DataText>
      </p>
      {editable && (open || canDelete) ? (
        <div className="flex flex-wrap gap-2">
          {open ? (
            <Button onClick={() => onEdit(closure)} data-testid="website-closure-edit">
              {t('edit')}
            </Button>
          ) : null}
          {canEnd ? (
            <Button onClick={() => setAsking('end')} data-testid="website-closure-end">
              {t('end_today')}
            </Button>
          ) : null}
          {canDelete ? (
            <Button
              variant="destructive"
              onClick={() => setAsking('delete')}
              data-testid="website-closure-delete"
            >
              {tAction('delete')}
            </Button>
          ) : null}
        </div>
      ) : null}
      <ConfirmDialog
        open={asking === 'end'}
        title={t('confirm_end.title')}
        consequence={t('confirm_end.consequence')}
        confirmLabel={t('end_today')}
        onCancel={() => setAsking(null)}
        onConfirm={() =>
          run(() =>
            update.mutateAsync({ end_date: today, expected_updated_at: closure.updated_at }),
          )
        }
      />
      <ConfirmDialog
        open={asking === 'delete'}
        title={t('confirm_delete.title')}
        consequence={t('confirm_delete.consequence')}
        confirmLabel={tAction('delete')}
        destructive
        irreversible
        onCancel={() => setAsking(null)}
        onConfirm={() => run(() => archive.mutateAsync({}))}
      />
    </li>
  );
}

/** P8.WEB.07 answers a `ClosureResult`; P8.WEB.08 answers the archived closure. */
function isResult(value: unknown): value is ClosureResult {
  return typeof value === 'object' && value !== null && 'affected_bookings' in value;
}

export function ClosuresSection({
  branchId,
  branchCode,
  siteOrigin,
  editable,
}: Readonly<{ branchId: string; branchCode: string; siteOrigin: string; editable: boolean }>) {
  const t = useTranslations('website.closures');
  const now = useNow();
  const today = todayMmt(now);
  const live = useLiveToast();
  const [all, setAll] = useState(false);
  const closures = useClosures(branchId, all, true);
  const [dialog, setDialog] = useState<{ closure?: BranchClosure } | null>(null);
  const [result, setResult] = useState<ClosureResult | null>(null);
  const [refused, setRefused] = useState<Refusal | null>(null);

  const saved = (next?: ClosureResult) => {
    live(siteOrigin, `/branches/${branchCode}`);
    setRefused(null);
    setResult(next ?? null);
  };
  const onRefused = (error: unknown) =>
    setRefused(
      error instanceof ApiProblem ? screenProblem(error) : { code: 'unknown', request_id: '' },
    );

  let list;
  if (closures.data === undefined && closures.isError) {
    const { code, request_id } = screenProblem(closures.error);
    list = (
      <ErrorState
        problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
        onRetry={() => closures.refetch()}
      />
    );
  } else if (closures.data === undefined) {
    list = (
      <div aria-busy="true" data-testid="website-closures-loading">
        <Skeleton shape="row" count={2} />
      </div>
    );
  } else if (closures.data.length === 0) {
    list = <EmptyState title={t('empty')} />;
  } else {
    list = (
      <ul className="grid divide-y divide-border" data-testid="website-closures-list">
        {closures.data.map((closure) => (
          <ClosureRow
            key={closure.id}
            closure={closure}
            editable={editable}
            today={today}
            onEdit={(row) => setDialog({ closure: row })}
            onSaved={saved}
            onRefused={onRefused}
          />
        ))}
      </ul>
    );
  }

  return (
    <section
      aria-labelledby="website-closures-title"
      className="grid gap-4"
      data-testid="website-closures"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="website-closures-title" className="text-lg font-semibold">
          {t('title')}
        </h2>
        {editable ? (
          <Button variant="primary" onClick={() => setDialog({})} data-testid="website-closure-add">
            {t('add')}
          </Button>
        ) : null}
      </div>
      <label className="flex items-center gap-2">
        <Switch checked={all} onChange={setAll} data-testid="website-closures-all" />
        <span>{t('show_all')}</span>
      </label>
      {refused === null ? null : (
        <FormAlert problem={refused} data-testid="website-closures-alert" />
      )}
      {result === null ? null : (
        <AffectedBookings result={result} onClose={() => setResult(null)} />
      )}
      {list}
      {dialog === null ? null : (
        <ClosureDialog
          branchId={branchId}
          {...(dialog.closure === undefined ? {} : { closure: dialog.closure })}
          onClose={() => setDialog(null)}
          onSaved={saved}
          onReload={async () => {
            const { data } = await closures.refetch({ throwOnError: true });
            return data?.find((row) => row.id === dialog.closure?.id);
          }}
        />
      )}
    </section>
  );
}
