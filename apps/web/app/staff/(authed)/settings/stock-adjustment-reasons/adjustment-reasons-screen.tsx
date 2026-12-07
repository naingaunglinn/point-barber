'use client';

import { Lock } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import type { Locale } from '@point/i18n';
import {
  type AdjustmentReason,
  AdjustmentReasonStatus,
  type Problem,
  localized,
} from '@point/shared';
import {
  Button,
  DataText,
  EmptyState,
  ErrorState,
  FormAlert,
  PageHeader,
  Skeleton,
  StatusBadge,
  toast,
} from '@point/ui';

import { AdjustmentReasonDialog } from '../../../../../components/adjustment-reasons/AdjustmentReasonDialog';
import { ReorderList } from '../../../../../components/settings/ReorderList';
import { useAdjustmentReasonAccess } from '../../../../../lib/adjustment-reasons/access';
import {
  useAdjustmentReasons,
  useReorderAdjustmentReasons,
  useSetAdjustmentReasonStatus,
} from '../../../../../lib/adjustment-reasons/queries';
import { ApiProblem } from '../../../../../lib/api/client';
import { screenProblem } from '../../../../../lib/pos/problem';
import { MainQueryState, RefusedPage } from '../../../../../lib/session/main-query-state';

// /settings/stock-adjustment-reasons — Settings › Stock adjustment reasons (add-product-catalogue spec "The
// adjustment reasons screen" · AD-SET-04 · AD-NAV-02 · AD-PERM-02 · D-STK-05 · design D11): every reason in
// `sort_order` as the shared reorder list — name in the UI language (Myanmar when the English one is empty),
// the muted badge on a disabled one (none on an ACTIVE one), Rename and Disable / Enable — never Delete or
// Archive — and one "Save order" that sends every id, the disabled ones too. Add, Rename, Disable / Enable and
// the order controls only with their code at company scope (AD-PERM-02); a read-only holder sees the list;
// without a reason code the forbidden page. The reason the write-off setting points at (`used_by_setting`) shows a
// lock icon with its note (add-product-lines task 7.6 · AD-SET-04) and offers Rename only: a Disable would be
// refused (`reason_in_use_by_setting`), so the control is not shown.

type Refusal = Pick<Problem, 'code' | 'request_id'>;
const NO_ANSWER: Refusal = { code: 'unknown', request_id: '' };
const refusalOf = (error: unknown): Refusal =>
  error instanceof ApiProblem ? error.problem : NO_ANSWER;

export function AdjustmentReasonsScreen() {
  const t = useTranslations('adjustment_reasons');
  const locale = useLocale() as Locale;
  const access = useAdjustmentReasonAccess();
  const [open, setOpen] = useState<{ readonly reason?: AdjustmentReason } | null>(null);
  const [alert, setAlert] = useState<Refusal | null>(null);
  const reasons = useAdjustmentReasons(access.any);
  const reorder = useReorderAdjustmentReasons();
  const setStatus = useSetAdjustmentReasonStatus();

  if (!access.any) return <RefusedPage code="forbidden" />;

  const name = (reason: AdjustmentReason) => localized(reason, 'name', locale);

  const saveOrder = async (ids: readonly string[]) => {
    setAlert(null);
    try {
      await reorder.mutateAsync(ids);
      toast.success(t('toast.reordered'));
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  const toggle = async (reason: AdjustmentReason) => {
    const disabling = reason.status === AdjustmentReasonStatus.ACTIVE;
    setAlert(null);
    try {
      await setStatus.mutateAsync({
        id: reason.id,
        status: disabling ? AdjustmentReasonStatus.INACTIVE : AdjustmentReasonStatus.ACTIVE,
      });
      toast.success(t(disabling ? 'toast.disabled' : 'toast.enabled'));
    } catch (error) {
      setAlert(refusalOf(error));
    }
  };

  const renderItem = (reason: AdjustmentReason) => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-semibold" data-testid={`adjustment-reason-row-${reason.id}`}>
        <DataText>{name(reason)}</DataText>
      </span>
      {reason.used_by_setting === null ? null : (
        <span
          role="img"
          aria-label={t('usedBySetting')}
          title={t('usedBySetting')}
          className="shrink-0 text-muted-foreground"
          data-testid={`adjustment-reason-lock-${reason.id}`}
        >
          <Lock aria-hidden className="size-4" />
        </span>
      )}
      {reason.status === AdjustmentReasonStatus.INACTIVE ? (
        <StatusBadge table="stock_adjustment_reasons" code={reason.status} />
      ) : null}
      <span className="ms-auto flex flex-wrap gap-2">
        {access.update ? (
          <Button
            onClick={() => setOpen({ reason })}
            data-testid={`adjustment-reason-rename-${reason.id}`}
          >
            {t('rename')}
          </Button>
        ) : null}
        {access.toggle && reason.used_by_setting === null ? (
          <Button
            onClick={() => void toggle(reason)}
            data-testid={`adjustment-reason-toggle-${reason.id}`}
          >
            {reason.status === AdjustmentReasonStatus.ACTIVE ? t('disable.action') : t('enable')}
          </Button>
        ) : null}
      </span>
    </div>
  );

  let content;
  if (reasons.data === undefined && reasons.isError) {
    const { code, request_id } = screenProblem(reasons.error);
    content = (
      <MainQueryState error={reasons.error}>
        <ErrorState
          problem={{ code, ...(request_id === '' ? {} : { request_id }) }}
          onRetry={() => reasons.refetch()}
        />
      </MainQueryState>
    );
  } else if (reasons.data === undefined) {
    content = <Skeleton shape="row" count={4} />;
  } else if (reasons.data.length === 0) {
    content = <EmptyState title={t('empty')} />;
  } else {
    content = (
      <ReorderList
        items={reasons.data}
        getId={(reason) => reason.id}
        renderItem={renderItem}
        onSave={saveOrder}
        saving={reorder.isPending}
        readOnly={!access.update}
        label={t('label')}
        testId="adjustment-reasons-order"
      />
    );
  }

  return (
    <div className="grid w-full gap-6" data-testid="adjustment-reasons-list">
      <title>{t('title')}</title>
      <PageHeader
        title={t('title')}
        subtitle={t('disable.help')}
        primary={{
          label: t('new'),
          allowed: access.create,
          onPress: () => setOpen({}),
          testId: 'adjustment-reason-new',
        }}
      />
      {alert === null ? null : <FormAlert problem={alert} data-testid="adjustment-reasons-alert" />}
      {content}
      {open === null ? null : (
        <AdjustmentReasonDialog
          {...(open.reason === undefined ? {} : { reason: open.reason })}
          onClose={() => setOpen(null)}
          onReload={async () => {
            const fresh = (await reasons.refetch({ throwOnError: true })).data ?? [];
            return fresh.find((reason) => reason.id === open.reason?.id);
          }}
        />
      )}
    </div>
  );
}
